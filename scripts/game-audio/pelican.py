"""鹈鹕骑车的音效和背景音乐：全部用真实乐器采样渲染，不用手算波形。

渲染器和采样库在隔壁的视频仓库 video-studio 里（tools/common/midi_render.py、tools/sfizz、samples/VCSL，CC0）。
默认按 ../video-studio 找，放在别处就设环境变量 VIDEO_STUDIO。还需要 ffmpeg 在 PATH 上。

    python scripts/game-audio/pelican.py

    python scripts/game-audio/pelican.py cave neon   只重渲这几首配乐（音效每次都重渲）

产出这些文件。mp3 在 scripts/game-audio/out/（不入库，传到 OSS 才会被网页用到），audio.json 进 src/features/pelican/audio/：
    sfx.mp3          所有音效拼成一条
    bgm_<短名>.mp3   每个场景一首配乐，循环段前后各多留了半秒
    audio.json       每个音效从第几秒开始、多长，每首配乐的循环点，哪个场景用哪首，文件名里的 stamp，这次生成的时刻 version

mp3 生成以后要传到 OSS 才会被网页用到：python scripts/game-audio/upload.py。
OSS 上的文件名不变（用户要求同名替换，stamp 沿用 audio.json 里已有的），网页请求时在地址后面带 ?v=version，
每次重新生成 version 都变，浏览器才不会拿着旧文件去配新的时间点。

中间文件在 scripts/game-audio/out/，不入库。

各家采样的录音音量能差几十分贝（马林巴比竖琴小二十多分贝，三角铁更小），直接混会有乐器完全听不见。
所以每样乐器先单独弹一个音量一量，统一拉到同一个峰值，再谈谁大谁小。
"""
from __future__ import annotations

import array
import json
import logging
import math
import os
import subprocess
import sys
import time
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STUDIO = Path(os.environ.get("VIDEO_STUDIO", ROOT.parent / "video-studio"))
sys.path.insert(0, str(STUDIO / "tools" / "common"))

import midi_render as mr  # noqa: E402

logger = logging.getLogger(__name__)

VCSL = STUDIO / "samples" / "VCSL" / "VCSL-master"
STRUCK = VCSL / "Idiophones" / "Struck Idiophones"
# 真录温暖木质/清脆互动音效包（Case Portman Audio — Cute & Cozy UI Audio Free Sample, Royalty-Free with Attribution）
COZY_SFX = Path(
    os.environ.get(
        "COZY_SFX_DIR",
        ROOT.parent / "artificial_store" / "Cute & Cozy UI Audio Free Sample" / "Sounds",
    )
)
WORK = Path(__file__).resolve().parent / "out"
DEST = ROOT / "src" / "features" / "pelican" / "audio"

RATE = 44100
# 音效之间留的空白（秒）。mp3 解码后开头可能多出几十毫秒，留够了才不会串到下一个
GAP = 0.2
# 背景音乐循环段前后各多留的长度（秒）
BGM_PAD = 0.5
# 校准时把每样乐器单个音的峰值都拉到这里（dB）
LEVEL = -14.0

# 一个音：起点拍、时值拍、键号、力度
Note = tuple[float, float, int, int]
# 一轨：乐器名、音符、相对音量（dB）。乐器名是 VOICES 里的名字，打击乐写 "kit"
Part = tuple[str, list[Note], float]

# 管弦乐和钢琴：VSCO 2 社区版（CC0），和 VCSL 放在同一个 samples 目录下
VSCO = STUDIO / "samples" / "VSCO-2-CE" / "VSCO-2-CE-master"
STEINWAY = VCSL / "Chordophones" / "Zithers" / "Grand Piano, Steinway B" / "NoSus"

# 有音高的乐器：采样文件夹、文件名里取音名的正则、余音多长（秒）、校准时弹哪个音、同一个音有好几个录音时挑文件名里带什么的、起音多慢（秒）。
# 音效还用卡林巴、钟琴、马林巴这些敲的；配乐用户两次嫌「尖锐、像电子合成的」，2026-11-13 起换成钢琴、长笛、单簧管领奏，
# 弦乐组铺底，大提琴、低音提琴拨弦做低音，挑的都是轻的那一档力度
PITCHED = {
    "kalimba": (VCSL / "Idiophones" / "Plucked Idiophones" / "Kalimba, Kenya", r"_([A-G][#b]?\d)_k\d+", 0.9, "B3", "", 0.0),
    "glock": (STRUCK / "Glockenspiel", r"loud_([A-G][#b]?\d)_", 1.4, "C6", "", 0.0),
    "marimba": (STRUCK / "Marimba", r"_([A-G][#b]?\d)_med_", 0.7, "C4", "", 0.0),
    "harp": (VCSL / "Chordophones" / "Composite Chordophones" / "Folk Harp", r"_([A-G][#b]?\d)_v3_", 1.3, "C4", "", 0.0),
    "chimes": (STRUCK / "Hand Chimes", r"sus_([A-G][#b]?\d)_r01", 2.0, "C5", "", 0.0),
    "piano": (STEINWAY, r"_Close_([A-G][#b]?\d)_vl", 1.5, "C4", "_vl2_", 0.0),
    "flute": (VSCO / "Woodwinds" / "Flute" / "susNV", r"_susNV_([A-G][#b]?\d)_", 0.55, "C5", "_v1", 0.095),
    "clarinet": (VSCO / "Woodwinds" / "Clarinet" / "susLong", r"_susLong_([A-G][#b]?\d)_", 0.5, "C4", "_v1_rr1", 0.075),
    "strings": (VSCO / "Strings" / "Violin Section" / "susVib", r"_susVib_([A-G][#b]?\d)_", 1.1, "A4", "_v1", 0.38),
    "cello": (VSCO / "Strings" / "Cello Section" / "susvib", r"susvib_([A-G][#b]?\d)_", 0.9, "C3", "_v1_", 0.24),
    "pizz": (VSCO / "Strings" / "Solo Contrabass" / "Pizz", r"_Pizz_([A-G][#b]?\d)_", 0.65, "C2", "_v1_rr1", 0.0),
}

# 打击乐：键号 -> 录音文件、在整套鼓里比别人大多少小多少（dB）
KIT = {
    36: ("Cajon/Cajon_hit1_f_rr1.wav", 0.0),
    38: ("Cajon/Cajon_hit3_mp_rr1.wav", -5.0),
    42: ("Shaker, Small/Mid_ShakerDouble_Down_rr1.wav", -11.0),
    44: ("Shaker, Small/Mid_ShakerDouble_Up_rr1.wav", -11.0),
    46: ("Shaker, Small/Mid_Shaker_Slap_rr1.wav", -7.0),
    54: ("Tambourine 1/Tamb1_Hit_v1_rr1_Mid.wav", -9.0),
    56: ("Tambourine 1/Tamb1_Shake_rr1_Mid.wav", -6.0),
    60: ("Bell Tree/Stroke/BellTree_Stroke_3_Mid.wav", -2.0),
    62: ("Mark Trees/Legacy/windchimes_fastAsc1.wav", -3.0),
    64: ("Mark Trees/Legacy/windchimes_asc1.wav", -3.0),
    65: ("Woodblock/wood_click_f_rr1.wav", -6.0),
    75: ("Claves/Claves1_Hit_v2_rr1_Mid.wav", -7.0),
    81: ("Triangles/Triangle1_Hit_v1_rr1_Mid.wav", 0.0),
}

# 乐器名 -> (sfz 文件, 校准出来要补多少 dB)。打击乐每个键单独一项，名字是 kit36 这样
VOICES: dict[str, tuple[Path, float]] = {}


def key(name: str) -> int:
    return mr.note_number(name)


def run(command: list[str]) -> None:
    """跑一条外部命令，失败时把它自己的报错原样打出来。"""
    done = subprocess.run(command, capture_output=True, text=True, encoding="utf8", errors="replace")
    if done.returncode != 0:
        raise SystemExit(f"命令失败（退出码 {done.returncode}）：{' '.join(command)}\n{done.stderr}")


def load(path: Path) -> array.array:
    with wave.open(str(path), "rb") as wav:
        if wav.getsampwidth() != 2 or wav.getnchannels() != 2 or wav.getframerate() != RATE:
            raise SystemExit(f"{path} 不是 {RATE} Hz 16 位立体声")
        samples = array.array("h")
        samples.frombytes(wav.readframes(wav.getnframes()))
    return samples


def save(path: Path, samples: array.array) -> None:
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(2)
        wav.setsampwidth(2)
        wav.setframerate(RATE)
        wav.writeframes(samples.tobytes())


def peak_db(samples: array.array) -> float:
    top = max((abs(value) for value in samples), default=0)
    return 20 * math.log10(max(top, 1) / 32768)


def rms_db(samples: array.array) -> float:
    if not samples:
        return -120.0
    mean = (sum(value * value for value in samples) / len(samples)) ** 0.5
    return 20 * math.log10(max(mean, 1) / 32768)


def sfizz(sfz: Path, midi: Path, wav: Path) -> None:
    run([str(mr.SFIZZ), "--sfz", str(sfz), "--midi", str(midi), "--wav", str(wav), "--samplerate", str(RATE), "--quality", "3", "--polyphony", "64"])


def measure(name: str, sfz: Path, note: int) -> float:
    """这样乐器单独弹一个音，量出峰值，返回要补多少 dB 才到 LEVEL。"""
    midi = mr.write_midi(WORK / f"cal_{name}.mid", 120, [[(0, 1, note, 100)]])
    raw = WORK / f"cal_{name}_raw.wav"
    sfizz(sfz, midi, raw)
    wav = WORK / f"cal_{name}.wav"
    run(["ffmpeg", "-v", "error", "-y", "-i", str(raw), "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(wav)])
    return LEVEL - peak_db(load(wav))


def prepare() -> None:
    """给每样乐器写 sfz 映射，并校准音量。"""
    for name, (folder, pattern, release, probe, prefer, attack) in PITCHED.items():
        if not folder.exists():
            raise SystemExit(f"采样目录不存在：{folder}")
        sfz = mr.sfz_from_notes(folder, WORK / f"{name}.sfz", pattern=pattern, prefer=prefer, extra=f"ampeg_attack={attack} ampeg_release={release} amp_veltrack=68")
        trim = measure(name, sfz, key(probe))
        VOICES[name] = (sfz, trim)
        logger.info("校准 %-8s 补 %+.1f dB", name, trim)
    for note, (sample, mix) in KIT.items():
        if not (STRUCK / sample).exists():
            raise SystemExit(f"采样不存在：{STRUCK / sample}")
        sfz = WORK / f"kit{note}.sfz"
        sfz.write_text(f"<control>\ndefault_path={STRUCK.as_posix()}/\n\n<group>\nloop_mode=one_shot amp_veltrack=60\n\n<region> sample={sample} key={note}\n", encoding="utf8")
        trim = measure(f"kit{note}", sfz, note)
        VOICES[f"kit{note}"] = (sfz, trim + mix)
        logger.info("校准 kit%-5d 补 %+.1f dB", note, trim)


def resolve(parts: list[Part]) -> list[tuple[Path, list[Note], float]]:
    """把乐器名换成 sfz 文件并补上校准量；打击乐按键号拆成一键一轨。"""
    out: list[tuple[Path, list[Note], float]] = []
    for name, notes, gain in parts:
        if name != "kit":
            sfz, trim = VOICES[name]
            out.append((sfz, notes, gain + trim))
            continue
        for note in sorted({item[2] for item in notes}):
            sfz, trim = VOICES[f"kit{note}"]
            out.append((sfz, [item for item in notes if item[2] == note], gain + trim))
    return out


def stems(name: str, bpm: float, parts: list[Part]) -> list[tuple[Path, float]]:
    """逐轨用 sfizz 渲染，返回每一轨的 wav 和它该乘的音量。"""
    out: list[tuple[Path, float]] = []
    for i, (sfz, notes, gain) in enumerate(resolve(parts)):
        midi = mr.write_midi(WORK / f"{name}_{i}.mid", bpm, [notes])
        wav = WORK / f"{name}_{i}.wav"
        sfizz(sfz, midi, wav)
        out.append((wav, gain))
    return out


def build_impulse_response(path: Path, duration: float, decay: float, cutoff_hz: int, predelay_ms: float, seed: int) -> Path:
    """生成温润的立体声自然厅堂脉冲响应（IR），替代发金属味的 aecho 梳状延时。"""
    rng = Seeded(seed)
    frames = int(RATE * duration)
    predelay = int(RATE * predelay_ms / 1000.0)
    raw_samples = array.array("h", [0] * (frames * 2))
    # 早期自然反射（模拟木质音乐厅/山谷墙面的左右错位首反射）
    early_taps = [
        (0.013, 0.34, 0.18),
        (0.021, 0.16, 0.30),
        (0.032, 0.24, 0.14),
        (0.045, 0.12, 0.22),
        (0.058, 0.18, 0.11),
        (0.074, 0.09, 0.15),
    ]
    for sec, gl, gr in early_taps:
        idx = predelay + int(sec * RATE)
        if 0 <= idx < frames:
            raw_samples[idx * 2] = int(32767 * gl * 0.45)
            raw_samples[idx * 2 + 1] = int(32767 * gr * 0.45)
    # 扩散尾音：左右独立淡粉噪按指数衰减，再用 ffmpeg 温润低通塑造木质吸声质感
    l_lp = 0.0
    r_lp = 0.0
    fade_in = int(RATE * 0.028)
    for i in range(predelay, frames):
        t = (i - predelay) / RATE
        env = math.exp(-t / decay)
        if i - predelay < fade_in:
            env *= (i - predelay) / max(1, fade_in)
        wl = rng() * 2.0 - 1.0
        wr = rng() * 2.0 - 1.0
        l_lp = 0.72 * l_lp + 0.28 * wl
        r_lp = 0.72 * r_lp + 0.28 * wr
        sl = raw_samples[i * 2] / 32767.0 + l_lp * env * 0.36
        sr = raw_samples[i * 2 + 1] / 32767.0 + r_lp * env * 0.36
        raw_samples[i * 2] = max(-32767, min(32767, int(sl * 32767)))
        raw_samples[i * 2 + 1] = max(-32767, min(32767, int(sr * 32767)))
    tmp = WORK / f"{path.stem}_raw.wav"
    save(tmp, raw_samples)
    run([
        "ffmpeg", "-v", "error", "-y", "-i", str(tmp),
        "-af", f"highpass=f=110,lowpass=f={cutoff_hz},equalizer=f=320:t=q:w=1.0:g=2.0,afade=t=out:st={max(0.1, duration - 0.15):.3f}:d=0.15",
        "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(path),
    ])
    return path


IR_FILES: dict[str, Path] = {}


def ensure_irs() -> None:
    IR_FILES["hall"] = build_impulse_response(WORK / "ir_hall.wav", duration=1.35, decay=0.34, cutoff_hz=3200, predelay_ms=16.0, seed=901)
    IR_FILES["cave"] = build_impulse_response(WORK / "ir_cave.wav", duration=2.30, decay=0.64, cutoff_hz=2800, predelay_ms=26.0, seed=907)


def mix(
    name: str,
    bpm: float,
    parts: list[Part],
    chain: str,
    *,
    pans: list[float] | None = None,
    stem_filters: list[str] | None = None,
    reverb_ir: str | None = None,
    reverb_wet: float = 0.24,
) -> Path:
    """渲染并混到一起：支持每轨独立声像定位、独立音色修整，以及真实立体声卷积混响（afir）。"""
    rendered = stems(name, bpm, parts)
    inputs: list[str] = []
    for wav, _ in rendered:
        inputs += ["-i", str(wav)]
    ir_index: int | None = None
    if reverb_ir and reverb_ir in IR_FILES:
        ir_index = len(rendered)
        inputs += ["-i", str(IR_FILES[reverb_ir])]
    labels_list: list[str] = []
    for i, (_, gain) in enumerate(rendered):
        extra_f = stem_filters[i] if stem_filters and i < len(stem_filters) else ""
        pan_val = pans[i] if pans and i < len(pans) else 0.0
        pan_f = ""
        if abs(pan_val) > 0.01:
            # 恒功率近似左右微摆，让每样原声乐器在声场里有真实位置感
            l_g = math.cos((pan_val + 1.0) * math.pi * 0.25) * 1.4142
            r_g = math.sin((pan_val + 1.0) * math.pi * 0.25) * 1.4142
            pan_f = f",pan=stereo|c0={l_g:.3f}*c0|c1={r_g:.3f}*c1"
        labels_list.append(f"[{i}:a]aformat=sample_fmts=flt,volume={gain:.2f}dB{extra_f}{pan_f}[a{i}];")
    labels = "".join(labels_list)
    joined = "".join(f"[a{i}]" for i in range(len(rendered))) + f"amix=inputs={len(rendered)}:normalize=0"
    if ir_index is not None:
        graph = (
            f"{labels}{joined},asplit[dry][ws];"
            f"[ws][{ir_index}:a]afir=dry=0:wet=1:gtype=peak[wet];"
            f"[dry][wet]amix=inputs=2:weights='1 {reverb_wet:.3f}':normalize=0{chain}"
        )
    else:
        graph = f"{labels}{joined}{chain}"
    out = WORK / f"{name}.wav"
    run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", graph, "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(out)])
    return out


def shape(samples: array.array, target: float, longest: float) -> array.array:
    """去掉开头的静音、把尾巴裁到几乎听不见的地方、峰值调到 target、结尾淡出。"""
    frames = len(samples) // 2
    loud = [max(abs(samples[i * 2]), abs(samples[i * 2 + 1])) for i in range(frames)]
    peak = max(loud) if loud else 0
    if peak == 0:
        raise SystemExit("渲染出来是静音，检查采样路径和音符的键号")
    # 「听不见」的门槛按这条声音自己的峰值往下算，不按满刻度算
    floor = peak * 10 ** (-44 / 20)
    first = next(i for i, value in enumerate(loud) if value > floor)
    last = max(i for i, value in enumerate(loud) if value > floor)
    first = max(0, first - int(RATE * 0.004))
    last = min(frames - 1, last + int(RATE * 0.05), first + int(RATE * longest))
    gain = 32767 * 10 ** (target / 20) / peak
    fade = int(RATE * 0.06)
    out = array.array("h")
    for i in range(first, last + 1):
        ramp = min(1.0, (last - i) / fade)
        for channel in (0, 1):
            out.append(max(-32767, min(32767, int(samples[i * 2 + channel] * gain * ramp))))
    return out


# 音效柔和修整与温润木质厅堂混响
SOFT = ",equalizer=f=240:t=q:w=1.2:g=1.4,lowpass=f=4800"
REVERB = ""


# 捡鱼还可以用的几样乐器（竖琴是默认的那一组 fish0 到 fish5）。都是拨的、敲的，一下就过去：
# 2026-11-14 用户说「有的场景捡鱼有哔的一声，不好听」，单簧管的短音和手钟的纯音听起来就是「哔」，去掉了
FISH_VOICES = ["kalimba", "marimba", "piano"]


def effects() -> dict[str, tuple[list[Part], bool, float, float]]:
    """每个音效：几轨音符、要不要混响、峰值（dB）、最长多少秒。速度都按 120 拍算，一拍半秒。
    2026-11-14 用户说音效是「重灾区，音调特别高，还抢了背景音乐」：整体往下挪了一个八度上下，不再用钟琴（最尖的那个），
    叮叮当当的高音换成竖琴、卡林巴的中低音区，混完的低通也压到 3800 Hz"""
    table: dict[str, tuple[list[Part], bool, float, float]] = {}
    # 吃鱼：连着吃的时候一条比一条高，六个音是一组五声音阶，放在中音区（原来从 E4 到 E5，上面还叠一层钟琴）
    for i, name in enumerate(["C4", "D4", "E4", "G4", "A4", "C5"]):
        table[f"fish{i}"] = ([("harp", [(0, 0.6, key(name), 92)], 0.0), ("kalimba", [(0, 0.5, key(name), 70)], -10.0)], False, -8.0, 0.6)
    # 每个场景捡鱼的声音不一样（2026-11-14 用户要的「每个场景拾取的音效有些许不同」）：同一组五声音阶换几样乐器，
    # 网页里再按这个场景配乐的调移一移（sound.ts 的 PICKUP_VOICE 和 audio.json 的 keys）
    for voice in FISH_VOICES:
        for i, name in enumerate(["C4", "D4", "E4", "G4", "A4", "C5"]):
            table[f"fish_{voice}{i}"] = ([(voice, [(0, 0.6, key(name), 86)], 0.0)], False, -8.0, 0.6)
    table["gold"] = ([("harp", [(0, 0.5, key("E4"), 90), (0.16, 0.5, key("G4"), 92), (0.32, 1.2, key("C5"), 96)], -2.0), ("kalimba", [(0, 0.8, key("C4"), 70)], -8.0)], True, -7.0, 1.5)
    table["bolt"] = (
        [
            ("chimes", [(0, 1.6, key("C4"), 84), (0, 1.6, key("G4"), 78)], 0.0),
            ("harp", [(0.2, 0.4, key("C4"), 86), (0.4, 0.4, key("G4"), 88), (0.6, 1.2, key("C5"), 92)], -3.0),
        ],
        True,
        -7.0,
        2.0,
    )
    table["pad"] = (
        [
            ("marimba", [(0, 0.2, key("C3"), 90), (0.1, 0.2, key("E3"), 92), (0.2, 0.2, key("G3"), 94), (0.3, 0.6, key("C4"), 98)], 0.0),
        ],
        True,
        -7.0,
        1.4,
    )
    table["jump"] = ([("marimba", [(0, 0.15, key("G2"), 90), (0.14, 0.4, key("D3"), 96)], 0.0), ("kit", [(0, 0.3, 65, 60)], -10.0)], False, -10.0, 0.6)
    table["land"] = ([("kit", [(0, 0.5, 36, 80), (0, 0.3, 46, 50)], 0.0)], False, -11.0, 0.5)
    # 冲刺不再出声：原来是一下铃鼓摇，加速带、能量罐、火箭底下也垫着一串风铃，2026-11-14 用户说「加速时有沙沙声」，都拿掉了
    # 穿过奖励圈：竖琴两个音往上，底下垫一个低八度（原来是钟琴 G5、D6）
    table["ring"] = ([("harp", [(0, 0.5, key("G3"), 86), (0.12, 0.9, key("D4"), 90), (0.12, 0.9, key("G4"), 80)], 0.0)], True, -9.0, 1.0)
    # 弹簧垫：马林巴从低到高很快地滑上去，像「嘣」的一下（整体低了一个八度）
    table["spring"] = (
        [
            ("marimba", [(i * 0.045, 0.25, key(name), 90 + i * 2) for i, name in enumerate(["C2", "G2", "C3", "E3", "G3", "C4"])], 0.0),
            ("kit", [(0, 0.3, 65, 76)], -8.0),
        ],
        False,
        -8.0,
        0.9,
    )
    # 撞上路障：木箱鼓闷的一下，加一声铃鼓，像撞翻了什么
    table["bump"] = ([("kit", [(0, 0.5, 36, 104), (0.02, 0.4, 38, 84), (0.04, 0.5, 54, 70), (0.03, 0.3, 65, 70)], 0.0), ("marimba", [(0, 0.3, key("C2"), 96)], -4.0)], False, -8.0, 0.7)
    # 掉下悬崖：马林巴从高往低一路滑下去，最后箱鼓闷的一下
    table["fall"] = (
        [
            ("marimba", [(i * 0.07, 0.3, key(name), 96 - i * 4) for i, name in enumerate(["C4", "A3", "F3", "D3", "C3", "A2", "F2"])], 0.0),
            ("kit", [(0.55, 0.5, 36, 100)], -4.0),
        ],
        False,
        -9.0,
        1.1,
    )
    # 超级加速：竖琴一口气刮上去，接一声低一点的手铃，像一下子被风推走
    table["super"] = (
        [
            ("harp", [(i * 0.035, 0.6, key(name), 78 + i * 2) for i, name in enumerate(["C3", "E3", "G3", "A3", "C4", "D4", "E4", "G4", "A4", "C5"])], 0.0),
            ("chimes", [(0.36, 1.6, key("C4"), 74), (0.36, 1.6, key("G4"), 68)], -7.0),
        ],
        True,
        -8.0,
        1.8,
    )
    table["gate"] = ([("chimes", [(0, 1.4, key("E4"), 66), (0.5, 1.4, key("G4"), 70), (1.0, 2.4, key("C4"), 74)], 0.0)], True, -11.0, 2.4)
    # 进新场景的声音也每个场景挑一种（sound.ts 的 GATE_VOICE）：竖琴刮上去、钢琴分解和弦、马林巴轻轻滚一串、铃树、长笛三个音
    table["gate_harp"] = ([("harp", [(i * 0.04, 0.8, key(name), 70 + i * 2) for i, name in enumerate(["C3", "D3", "E3", "G3", "A3", "C4", "D4", "E4", "G4"])] + [(0.45, 2, key(n), 80) for n in ("C4", "E4", "G4")], 0.0)], True, -11.0, 2.4)
    table["gate_piano"] = ([("piano", [(i * 0.16, 2.2 - i * 0.16, key(n), 70) for i, n in enumerate(["C4", "E4", "G4", "C5"])], 0.0)], True, -11.0, 2.4)
    table["gate_marimba"] = ([("marimba", [(i * 0.14, 0.45, key(n), 64 + i * 5) for i, n in enumerate(["G3", "C4", "E4", "G4"])] + [(0.62, 1.3, key("C5"), 78)], 0.0)], True, -11.0, 2.2)
    table["gate_bell"] = ([("kit", [(0, 2, 60, 70)], 0.0), ("chimes", [(0.3, 1.8, key("C4"), 64), (0.3, 1.8, key("G4"), 58)], -4.0)], True, -11.0, 2.4)
    # 用温暖竖琴 + 卡林巴清风三音取代原先较生硬的长笛采样
    table["gate_flute"] = (
        [
            ("harp", [(0, 0.55, key("G4"), 66), (0.36, 0.55, key("A4"), 70), (0.72, 1.6, key("C5"), 74)], 0.0),
            ("kalimba", [(0.72, 1.1, key("C4"), 62)], -8.0),
        ],
        True,
        -11.5,
        2.3,
    )
    table["bell"] = ([("kit", [(0, 0.5, 81, 80), (0.36, 1.2, 81, 88)], 0.0)], True, -10.0, 1.4)
    run_up = [(i * 0.25, 0.3, key(name), 90 + i * 4) for i, name in enumerate(["C4", "E4", "G4", "C5"])]
    chord = [(1.25, 2.4, key(name), 100) for name in ["C4", "E4", "G4", "C5"]]
    table["finish"] = (
        [
            ("harp", run_up + chord, 0.0),
            ("chimes", [(1.25, 3, key("C4"), 80), (1.25, 3, key("G4"), 74)], -6.0),
            ("kit", [(1.25, 3, 64, 70)], -8.0),
        ],
        True,
        -6.0,
        4.0,
    )
    return table


# 自然音（2026-11-14 用户要的「适当加一点自然音，比如动物声、树叶沙沙声，声音很小，不影响主音效」）：
# 海浪是海洋鼓（一面里面装着钢珠的鼓，慢慢倾斜就是浪声）的三段录音，鸟叫是鸟哨的一长一短。名字 -> 录音、ffmpeg 滤镜、峰值（dB）、最长多少秒
OCEAN = VCSL / "Membranophones" / "Other Membranophones" / "Ocean Drum"
WHISTLE = VCSL / "Aerophones" / "Edge-blown Aerophones" / "Ball Whistle"
NATURE = {
    "wave0": (OCEAN / "OceanDrum_Sus_1_Mid.wav", "lowpass=f=2600,afade=t=in:d=0.6", -12.0, 7.0),
    "wave1": (OCEAN / "OceanDrum_Sus_2_Mid.wav", "lowpass=f=2600,afade=t=in:d=0.6", -12.0, 7.0),
    "wave2": (OCEAN / "OceanDrum_Sus_3_Mid.wav", "lowpass=f=2600,afade=t=in:d=0.6", -12.0, 7.0),
    "bird0": (WHISTLE / "Main_BallWhistle_Short-001.wav", "highpass=f=700,lowpass=f=5200", -12.0, 1.6),
    "bird1": (WHISTLE / "Main_BallWhistle_Long-001.wav", "highpass=f=700,lowpass=f=5200", -12.0, 3.0),
}


# 真录木质/温暖治愈系互动音效覆盖表（来自 Case Portman Audio - Cute & Cozy UI Audio Free Sample）：
# name -> (wav 文件名, ffmpeg 温润修音滤镜, 可选底层原声乐器叠加 parts, 叠加相对增益 dB, 目标峰值 dB, 最长秒数, 是否走厅堂混响)
COZY_EFFECTS: dict[str, tuple[str, str, list[Part] | None, float, float, float, bool]] = {
    "gold": ("Currency.wav", "equalizer=f=320:t=q:w=1.2:g=1.6,lowpass=f=5600", None, 0.0, -7.5, 1.2, False),
    "ring": ("Confirm.wav", "asetrate=44100*1.04,aresample=44100,equalizer=f=280:t=q:w=1.1:g=1.4,lowpass=f=5400", None, 0.0, -8.0, 1.0, False),
    "super": ("Unlock.wav", "equalizer=f=280:t=q:w=1.2:g=1.5,lowpass=f=5400", None, 0.0, -7.5, 1.4, False),
    "bolt": (
        "Purchase.wav",
        "equalizer=f=300:t=q:w=1.2:g=1.4,lowpass=f=5200",
        [("harp", [(0.04, 0.9, key("G4"), 78), (0.12, 1.1, key("C5"), 82)], -9.0)],
        -9.0,
        -7.5,
        1.5,
        True,
    ),
    "pad": (
        "Highlight.wav",
        "equalizer=f=320:t=q:w=1.1:g=1.5,lowpass=f=4800",
        [("harp", [(0.02, 0.5, key("C4"), 76), (0.07, 0.5, key("E4"), 80), (0.12, 0.8, key("G4"), 84)], -7.0)],
        -7.0,
        -8.0,
        1.1,
        True,
    ),
    "spring": ("Menu_Open.wav", "asetrate=44100*0.96,aresample=44100,equalizer=f=240:t=q:w=1.0:g=2.0,lowpass=f=5000", None, 0.0, -7.8, 0.9, False),
    "jump": ("Clicked_In.wav", "asetrate=44100*0.92,aresample=44100,lowpass=f=4200", None, 0.0, -9.5, 0.45, False),
    "land": ("Button_Pressed.wav", "asetrate=44100*0.80,aresample=44100,lowpass=f=1700", None, 0.0, -10.5, 0.42, False),
    "bump": (
        "Lock.wav",
        "asetrate=44100*0.86,aresample=44100,lowpass=f=3200",
        [("kit", [(0.0, 0.45, 36, 94), (0.02, 0.3, 65, 64)], -4.0)],
        -5.0,
        -8.0,
        0.65,
        False,
    ),
    "fall": ("Failure.wav", "equalizer=f=260:t=q:w=1.1:g=1.8,lowpass=f=4400", None, 0.0, -8.5, 1.15, False),
    "bell": (
        "Currency.wav",
        "asetrate=44100*1.12,aresample=44100,lowpass=f=5400",
        [("kit", [(0.0, 0.5, 81, 68), (0.28, 0.9, 81, 74)], -11.0)],
        -11.0,
        -9.5,
        1.25,
        True,
    ),
    "finish": (
        "Success.wav",
        "equalizer=f=260:t=q:w=1.1:g=1.6,lowpass=f=5800",
        [("harp", [(0.18 + i * 0.06, 2.2, key(n), 82 + i * 3) for i, n in enumerate(["C4", "E4", "G4", "B4", "C5"])], -6.5)],
        -6.5,
        -6.5,
        3.2,
        True,
    ),
}

# 将全部 24 个五声音阶拾取音效（默认竖琴 + 卡林巴/马林巴/钢琴四套场景音色）统一升级为
# 「真录治愈系触感点击 + 真实原声乐器同音高叠层」，彻底消除单薄电子感且保留各场景音色差异
_FISH_NOTES = [("C4", 0), ("D4", 2), ("E4", 4), ("G4", 7), ("A4", 9), ("C5", 12)]
_FISH_COZY_SPEC: dict[str, tuple[str, float, str, float]] = {
    "": ("Highlight.wav", 0.86, "harp", -7.5),
    "_kalimba": ("Dialogue_Blip.wav", 0.88, "kalimba", -6.0),
    "_marimba": ("Clicked_Out.wav", 0.90, "marimba", -5.0),
    "_piano": ("Highlight.wav", 0.82, "piano", -5.5),
}
for _suffix, (_wav_name, _base_rate, _inst, _layer_db) in _FISH_COZY_SPEC.items():
    for _idx, (_note_name, _semi) in enumerate(_FISH_NOTES):
        _rate = _base_rate * (2.0 ** (_semi / 12.0))
        COZY_EFFECTS[f"fish{_suffix}{_idx}"] = (
            _wav_name,
            f"asetrate=44100*{_rate:.5f},aresample=44100,equalizer=f=280:t=q:w=1.1:g=1.4,lowpass=f=4600",
            [(_inst, [(0.0, 0.52, key(_note_name), 84)], _layer_db)],
            _layer_db,
            -8.2,
            0.55,
            False,
        )


def render_cozy_effect(name: str, spec: tuple[str, str, list[Part] | None, float, float, float, bool]) -> array.array:
    filename, chain, layer_parts, layer_db, target, longest, use_reverb = spec
    src = COZY_SFX / filename
    base_wav = WORK / f"cozy_{name}_base.wav"
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-af", chain, "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(base_wav)])
    if layer_parts:
        layer_wav = mix(f"cozy_{name}_layer", 120, layer_parts, SOFT, reverb_ir="hall" if use_reverb else None, reverb_wet=0.22)
        out_wav = WORK / f"cozy_{name}_mix.wav"
        run([
            "ffmpeg", "-v", "error", "-y",
            "-i", str(base_wav), "-i", str(layer_wav),
            "-filter_complex", f"[0:a]aformat=sample_fmts=flt[b];[1:a]aformat=sample_fmts=flt,volume={layer_db:.1f}dB[l];[b][l]amix=inputs=2:normalize=0,lowpass=f=5600",
            "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(out_wav),
        ])
        return shape(load(out_wav), target, longest)
    if use_reverb and "hall" in IR_FILES:
        out_wav = WORK / f"cozy_{name}_rev.wav"
        run([
            "ffmpeg", "-v", "error", "-y",
            "-i", str(base_wav), "-i", str(IR_FILES["hall"]),
            "-filter_complex", "[0:a]aformat=sample_fmts=flt,asplit[d][w];[w][1:a]afir=dry=0:wet=1:gtype=peak[r];[d][r]amix=inputs=2:weights='1 0.16':normalize=0",
            "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(out_wav),
        ])
        return shape(load(out_wav), target, longest)
    return shape(load(base_wav), target, longest)


def build_effects() -> dict[str, list[float]]:
    sprite = array.array("h")
    gap = array.array("h", [0] * (int(RATE * GAP) * 2))
    marks: dict[str, list[float]] = {}
    sprite.extend(gap)
    has_cozy = COZY_SFX.exists()
    if has_cozy:
        logger.info("已启用真录温暖音效包：%s", COZY_SFX)
    for name, (parts, reverb, target, longest) in effects().items():
        if has_cozy and name in COZY_EFFECTS and (COZY_SFX / COZY_EFFECTS[name][0]).exists():
            clip = render_cozy_effect(name, COZY_EFFECTS[name])
        else:
            clip = shape(load(mix(name, 120, parts, SOFT, reverb_ir="hall" if reverb else None, reverb_wet=0.2)), target, longest)
        marks[name] = [round(len(sprite) / 2 / RATE, 4), round(len(clip) / 2 / RATE, 4)]
        logger.info("音效 %-7s 长 %.2f 秒，平均响度 %.1f dB", name, marks[name][1], rms_db(clip))
        sprite.extend(clip)
        sprite.extend(gap)
    # 自然音里用真录音的那几样（海浪、鸟叫），也拼进这一条。风声、树叶沙沙、流水、滴水、虫鸣是网页里拿噪声现做的（sound.ts 的 ambience）
    for name, (source, chain, target, longest) in NATURE.items():
        if not source.exists():
            raise SystemExit(f"采样不存在：{source}")
        wav_in = WORK / f"nature_{name}.wav"
        run(["ffmpeg", "-v", "error", "-y", "-i", str(source), "-af", chain, "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(wav_in)])
        clip = shape(load(wav_in), target, longest)
        marks[name] = [round(len(sprite) / 2 / RATE, 4), round(len(clip) / 2 / RATE, 4)]
        logger.info("自然音 %-6s 长 %.2f 秒，平均响度 %.1f dB", name, marks[name][1], rms_db(clip))
        sprite.extend(clip)
        sprite.extend(gap)
    wav = WORK / "sfx.wav"
    save(wav, sprite)
    run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-c:a", "libmp3lame", "-b:a", "96k", str(WORK / "sfx.mp3")])
    return marks


# 背景音乐：每个场景一首（用户要求「每个场景最好有不同的音乐」），调、速度、领奏乐器、伴奏和节奏型都不同，旋律按场景自己的种子生成。
# 用户嫌过早先那首「有点尖锐」：领奏是中音区的马林巴，后半圈还有钟琴在高八度跟着。现在领奏压在中音区、不用钟琴，混完再削一刀高频
BARS = 16
# 和弦级数 -> 根音离主音几个半音、大三还是小三
DEGREES = {
    "I": (0, "maj"), "ii": (2, "min"), "iii": (4, "min"), "IV": (5, "maj"), "V": (7, "maj"), "vi": (9, "min"),
    "i": (0, "min"), "iv": (5, "min"), "v": (7, "min"), "III": (3, "maj"), "VI": (8, "maj"), "VII": (10, "maj"),
    # 特别的调式里用到的：降二级大三（西佳兹、都节）、降七级（混合利底亚）、二级大三（利底亚）、降七级小三
    "bII": (1, "maj"), "bVII": (10, "maj"), "II": (2, "maj"), "bvii": (10, "min"),
}
PROGRESSIONS = {
    "maj": [
        ["I", "I", "vi", "vi", "IV", "IV", "V", "V", "I", "iii", "IV", "V", "vi", "IV", "V", "V"],
        ["I", "V", "vi", "IV", "I", "V", "IV", "IV", "vi", "IV", "I", "V", "vi", "IV", "ii", "V"],
        ["I", "IV", "I", "V", "vi", "IV", "ii", "V", "I", "IV", "iii", "vi", "ii", "IV", "V", "V"],
    ],
    "min": [
        ["i", "i", "VI", "VI", "III", "III", "VII", "VII", "i", "iv", "VI", "VII", "i", "iv", "v", "v"],
        ["i", "VII", "VI", "VII", "i", "VII", "VI", "v", "iv", "VI", "III", "VII", "iv", "VI", "v", "v"],
    ],
}
# 旋律用五声音阶（相对主音的半音数），不会有刺耳的半音
PENTA = {"maj": [0, 2, 4, 7, 9], "min": [0, 3, 5, 7, 10]}
# 两小节一句的节奏型：（句内第几拍，几拍长）。慢歌用后两种，音少一点
RHYTHMS = [
    [(0, 1), (1, 0.5), (1.5, 0.5), (2, 1), (3, 1), (4, 1.5), (5.5, 0.5), (6, 2)],
    [(0, 0.5), (0.5, 0.5), (1, 1), (2, 0.5), (2.5, 0.5), (3, 1), (4, 1), (5, 1), (6, 2)],
    [(0, 1.5), (1.5, 0.5), (2, 1), (3, 1), (4, 0.5), (4.5, 0.5), (5, 1), (6, 1.5), (7.5, 0.5)],
    [(0, 2), (2, 1), (3, 1), (4, 3), (7, 1)],
    [(0, 1), (1, 1), (2, 2), (4, 1.5), (5.5, 0.5), (6, 2)],
    # 附点的跳音，蹦蹦跳跳（气球之丘）
    [(0, 0.75), (0.75, 0.25), (1, 0.75), (1.75, 0.25), (2, 1), (3, 1), (4, 0.75), (4.75, 0.25), (5, 0.75), (5.75, 0.25), (6, 2)],
]
# 三拍子两小节一句（六拍）
RHYTHMS3 = [
    [(0, 1), (1, 1), (2, 1), (3, 2), (5, 1)],
    [(0, 2), (2, 1), (3, 1.5), (4.5, 0.5), (5, 1)],
    [(0, 1), (1, 0.5), (1.5, 0.5), (2, 1), (3, 3)],
]

# 每个场景一首（2026-11-14 用户要「每个场景的音乐都有它自己的专属特性」）：除了调、速度、领奏，每首还有自己的音阶、拍子、和弦进行、
# 伴奏织体、低音、节奏型和一点特色（浪花、灯塔的钟、手铃、竖琴刮奏……）。不写的项用默认：四拍子、五声音阶、随机挑一套和弦进行
SONGS: list[dict] = [
    # 海滨晨光：明亮温暖的原声钢琴与竖琴分解和弦、低音拨弦与海风沙锤，去掉生硬长笛和厚重电子弦乐感
    dict(name="海滨晨光", slug="beach", tonic=62, mode="maj", bpm=100, lead="piano", comp="harp8", bass="pizz", groove="light", extras=["waves"], seed=11),
    # 花田风车：三拍子的轻快圆舞曲，温润木质马林巴领奏，原声钢琴「嘭-嚓-嚓」
    dict(name="花田风车", slug="flower", tonic=65, mode="maj", bpm=134, meter=3, lead="marimba", comp="waltz", bass="oompah", groove="waltz",
         chords=["I", "I", "V", "V", "V", "V", "I", "I", "IV", "IV", "I", "I", "ii", "V", "I", "I"], seed=23),
    # 樱花大道：日本的都节音阶（1 b2 4 5 b6），柔和原声钢琴如清风拂樱，竖琴古筝拨五度八度，梆子轻敲
    dict(name="樱花大道", slug="sakura", tonic=57, mode="min", bpm=80, lead="piano", comp="koto", bass="drone", groove="hyoshigi",
         scale=[0, 1, 5, 7, 8], chords=["i", "i", "bII", "i", "iv", "iv", "VI", "v", "i", "bII", "iv", "i", "VI", "iv", "v", "i"], seed=37),
    # 松林小屋：混合利底亚的温暖木质民谣，卡林巴与竖琴交织，木鱼轻轻打拍
    dict(name="松林小屋", slug="pine", tonic=55, mode="maj", bpm=92, lead="kalimba", comp="harp8", bass="cello", groove="clock",
         scale=[0, 2, 4, 7, 9, 10], chords=["I", "I", "bVII", "I", "IV", "IV", "I", "V", "I", "bVII", "IV", "I", "vi", "IV", "V", "I"], seed=41),
    # 秋日山谷：多利亚调式的慢歌，钢琴领奏，大提琴在底下拉一条对位旋律
    dict(name="秋日山谷", slug="autumn", tonic=64, mode="min", bpm=74, lead="piano", comp="sparse", bass="cello", groove="none", extras=["counter"],
         scale=[0, 2, 3, 5, 7, 9, 10], chords=["i", "IV", "i", "IV", "III", "VII", "iv", "v", "i", "IV", "VII", "III", "VI", "IV", "v", "i"], seed=53),
    # 沙漠峡谷：西佳兹音阶（1 b2 3 4 5 b6 b7），拨弦感温暖卡林巴领奏，箱鼓打中东「咚-嗒」节奏
    dict(name="沙漠峡谷", slug="desert", tonic=62, mode="maj", bpm=96, lead="kalimba", comp="pizzoff", bass="drone", groove="maqsum",
         scale=[0, 1, 4, 5, 7, 8, 10], chords=["I", "I", "bII", "I", "I", "bvii", "bII", "I", "I", "bII", "I", "bvii", "bII", "bII", "I", "I"], seed=67),
    # 棕榈晚霞：海风波萨诺瓦，温暖原声钢琴领奏 + 竖琴切分、响棒 3-2 克拉维节奏
    dict(name="棕榈晚霞", slug="palm", tonic=58, mode="maj", bpm=92, lead="piano", comp="harp8", bass="bossa", groove="bossa", sevenths=True,
         chords=["I", "vi", "ii", "V", "I", "vi", "ii", "V", "IV", "iv", "iii", "vi", "ii", "V", "I", "V"], seed=71),
    # 灯塔夜海：三拍子的摇篮曲，钢琴领奏、竖琴像浪一样轻摇，远处的灯塔偶敲一下钟
    dict(name="灯塔夜海", slug="lighthouse", tonic=56, mode="maj", bpm=78, meter=3, lead="piano", comp="rock", bass="cello", groove="none", extras=["bell"],
         chords=["I", "IV", "I", "V", "vi", "IV", "I", "V", "I", "IV", "iii", "vi", "IV", "V", "I", "I"], chain="cave", seed=83),
    # 霓虹都市：城市爵士放克，原声钢琴律动 + 低音提琴八度拨弦 + 轻快箱鼓铃鼓
    dict(name="霓虹都市", slug="neon", tonic=57, mode="min", bpm=114, lead="piano", comp="stabs", bass="octave", groove="dance", sevenths=True, seed=97),
    # 极光雪原：利底亚调式，晶莹原声钢琴与竖琴分解和弦、温暖大提琴与手铃点缀
    dict(name="极光雪原", slug="aurora", tonic=64, mode="maj", bpm=68, lead="piano", comp="harp8", bass="cello", groove="shimmer", extras=["sparkle"],
         scale=[0, 2, 4, 6, 7, 9, 11], chords=["I", "II", "I", "II", "iii", "II", "vi", "V", "I", "II", "iii", "vi", "IV", "II", "V", "I"], chain="cave", pool=[3], seed=101),
    # 雪山黎明：柔和晨光钢琴 + 大提琴温厚铺底，如初雪朝阳
    dict(name="雪山黎明", slug="dawn", tonic=60, mode="maj", bpm=80, lead="piano", comp="harp8", bass="cello", groove="soft",
         chords=["I", "IV", "I", "V", "vi", "IV", "V", "V", "I", "iii", "IV", "I", "ii", "IV", "V", "I"], pool=[3, 4], seed=113),
    # 气球之丘：俏皮木质马林巴小步舞曲，钢琴轻点伴奏，活力又毫无电子感
    dict(name="气球之丘", slug="balloon", tonic=67, mode="maj", bpm=118, lead="marimba", comp="march", bass="pizz", groove="march", pool=[5, 1], seed=127),
    # 高山峡谷：阳光原野味，温润木质马林巴领奏 + 竖琴扫弦 + 木鱼轻哒马蹄声
    dict(name="高山峡谷", slug="canyon", tonic=62, mode="maj", bpm=104, lead="marimba", comp="strum", bass="country", groove="trot",
         scale=[0, 2, 4, 7, 9, 10], chords=["I", "I", "bVII", "I", "IV", "IV", "I", "V", "I", "bVII", "IV", "I", "IV", "V", "I", "I"], seed=131),
    # 溪谷飞瀑：竖琴十六分音符如清泉流动，灵动木质卡林巴领奏与大提琴轻伴
    dict(name="溪谷飞瀑", slug="creek", tonic=65, mode="maj", bpm=90, lead="kalimba", comp="flow", bass="cello", groove="soft", seed=139),
    # 水晶洞穴：深邃晶莹的小调原声钢琴与低音大提琴，手铃如水滴落入溶洞
    dict(name="水晶洞穴", slug="cave", tonic=54, mode="min", bpm=70, lead="piano", comp="sparse", bass="drone", groove="drip", extras=["drips"], chain="cave", pool=[3], seed=149),
    # 云海断桥：开阔高空原声钢琴与竖琴云浪刮奏，手铃闪耀
    dict(name="云海断桥", slug="cloudbridge", tonic=63, mode="maj", bpm=98, lead="piano", comp="harp8", bass="pizz", groove="light", extras=["sweep", "sparkle"], seed=163),
]
# 各轨相对音量（dB）：大幅压低容易显 MIDI 电子感的弦乐长音 pad，把舞台让给真实原声钢琴/竖琴/木质敲击/大提琴
GAINS = {"lead": 0.0, "pad": -19.5, "comp": -6.8, "bass": -5.8, "drums": -13.2, "extra": -11.5}
# 各轨立体声场位置（-1 左，+1 右），告别单声道拥挤感
PANS = {"lead": 0.06, "pad": 0.0, "comp": -0.26, "bass": 0.0, "drums": 0.16, "extra": 0.28}
# 伴奏用什么乐器
COMP_VOICE = {"harp8": "harp", "koto": "harp", "rock": "harp", "flow": "harp", "strum": "harp", "pizzoff": "pizz",
              "waltz": "piano", "bossa": "piano", "stabs": "piano", "chorale": "piano", "march": "piano", "sparse": "piano"}
# 温润原声母带处理链：去掉发硬的 2.4kHz 鼻音、补一点 220Hz 木质暖度、柔顺高切，配合真立体声卷积混响（afir）
MUSIC_CHAIN = ",highpass=f=32,equalizer=f=220:t=q:w=1.1:g=1.8,equalizer=f=2400:t=q:w=1.3:g=-2.2,lowpass=f=6400,loudnorm=I=-20.5:TP=-2.5:LRA=9,alimiter=limit=0.88"
CHAINS = {"cave": ",highpass=f=32,equalizer=f=200:t=q:w=1.1:g=2.0,equalizer=f=2400:t=q:w=1.3:g=-2.4,lowpass=f=5600,loudnorm=I=-20.5:TP=-2.5:LRA=9,alimiter=limit=0.88"}


def chord_notes(tonic: int, degree: str) -> list[int]:
    """这个和弦的三个音，放在主音往下一个八度那一组。"""
    root, quality = DEGREES[degree]
    base = tonic - 12 + root
    return [base, base + (4 if quality == "maj" else 3), base + 7]


def seventh(tonic: int, degree: str) -> int:
    """七和弦的七音：一级、四级是大七，其余大三和弦是属七，小三和弦是小七。"""
    root, quality = DEGREES[degree]
    base = tonic - 12 + root
    return base + (11 if quality == "maj" and degree in ("I", "IV") else 10)


def write_melody(tonic: int, scale_steps: list[int], chords: list[str], meter: int, pool: list[int], random) -> list[Note]:
    """生成十六小节的旋律：八句、两小节一句，按 A A' B C A A' B' 尾 排。强拍落在和弦音上，其余按音阶一步一步走。"""
    scale = sorted({tonic + octave * 12 + step for octave in (-1, 0, 1) for step in scale_steps})
    # 旋律最高只到主音往上一个八度（原来到十六个半音，用户嫌音调高）
    scale = [note for note in scale if tonic - 5 <= note <= tonic + 12]
    rhythms = RHYTHMS if meter == 4 else RHYTHMS3

    def phrase(start_bar: int, rhythm: list[tuple[float, float]], last: int) -> list[tuple[float, float, int]]:
        out: list[tuple[float, float, int]] = []
        for index, (beat, dur) in enumerate(rhythm):
            bar = start_bar + int(beat // meter)
            tones = {note % 12 for note in chord_notes(tonic, chords[bar])}
            strong = beat % (2 if meter == 4 else 3) == 0
            if strong or index == len(rhythm) - 1:
                near = sorted((note for note in scale if note % 12 in tones), key=lambda note: abs(note - last) + random() * 3)
                # 和弦音一个都不在音阶里（特别的调式里会有），就落在最近的音阶音上
                pick = near[0] if near else min(scale, key=lambda note: abs(note - last))
                # 句尾落在和弦根音上，听着像说完了一句
                if index == len(rhythm) - 1:
                    root = (chord_notes(tonic, chords[bar])[0]) % 12
                    roots = [note for note in scale if note % 12 == root]
                    if roots:
                        pick = min(roots, key=lambda note: abs(note - last))
            else:
                at = min(range(len(scale)), key=lambda i: abs(scale[i] - last))
                move = random.choice([-2, -1, -1, 1, 1, 2])
                pick = scale[max(0, min(len(scale) - 1, at + move))]
            out.append((beat, dur, pick))
            last = pick
        return out

    choices = [i % len(rhythms) for i in pool]
    pick_rhythm = lambda: rhythms[choices[int(random() * len(choices))]]
    a = phrase(0, pick_rhythm(), tonic + 4)
    # A' 前一小节和 A 一样，后一小节换个说法
    head = [note for note in a if note[0] < meter]
    a2 = head + [note for note in phrase(2, pick_rhythm(), head[-1][2]) if note[0] >= meter]
    b = phrase(4, pick_rhythm(), tonic + 7)
    c = phrase(6, pick_rhythm(), b[-1][2])
    b2 = phrase(12, pick_rhythm(), tonic + 9)
    end = phrase(14, pick_rhythm(), b2[-1][2])
    notes: list[Note] = []
    step = 2 * meter
    for k, body in enumerate([a, a2, b, c, a, a2, b2, end]):
        for beat, dur, note in body:
            notes.append((k * step + beat, dur, note, 78 if beat % (2 if meter == 4 else 3) == 0 else 68))
    return notes


class Seeded:
    """固定种子的随机数，同一个场景每次生成都是同一首。"""

    def __init__(self, seed: int) -> None:
        self.state = seed * 2654435761 % 4294967296

    def __call__(self) -> float:
        self.state = (self.state * 1664525 + 1013904223) % 4294967296
        return self.state / 4294967296

    def choice(self, items: list[int]) -> int:
        return items[int(self() * len(items))]


def comp_bar(style: str, start: float, meter: int, low: int, mid: int, top: int, sev: int | None, bar: int, scale: list[int]) -> list[Note]:
    """伴奏一小节。low mid top 是和弦的三个音（主音往下一个八度那一组），sev 是七音（不用七和弦时是 None）。"""
    out: list[Note] = []
    if style == "harp8":
        # 竖琴：八分音符的分解和弦
        for step, note in enumerate([low, top, mid + 12, top, low + 12, top, mid + 12, top][: meter * 2]):
            out.append((start + step * 0.5, 1.5, note, 58 if step % 2 == 0 else 46))
    elif style == "koto":
        # 像古筝：拨五度和八度，句头一个小倚音
        for beat, note, vel in ((0, low + 12, 60), (0.5, top + 12, 48), (1, low + 24, 54), (2, top + 12, 56), (2.75, low + 23, 36), (3, low + 24, 50)):
            out.append((start + beat, 1.4, note, vel))
    elif style == "rock":
        # 摇篮曲：三拍里六个八分音符，一高一低像浪
        for step, note in enumerate([low, top, mid + 12, top + 12, mid + 12, top]):
            out.append((start + step * 0.5, 1.6, note, 52 if step == 0 else 40))
    elif style == "flow":
        # 溪水：十六分音符上去再下来，两个八度
        line = [low, mid, top, low + 12, mid + 12, top + 12, low + 24, top + 12]
        for step, note in enumerate(line + line[::-1]):
            out.append((start + step * 0.25, 0.9, note, 44 if step % 4 == 0 else 34))
    elif style == "strum":
        # 扫弦：一拍和三拍重重地扫，后半拍轻轻带一下，每个音错开一点点
        for beat, vel in ((0, 58), (1.5, 38), (2, 52), (3.5, 38)):
            for k, note in enumerate((low + 12, mid + 12, top + 12, low + 24)):
                out.append((start + beat + k * 0.03, 1.2, note, vel))
    elif style == "pizzoff":
        # 拨弦：反拍上一下一下的和弦音
        for beat, note in ((0.5, mid), (1.5, top), (2.5, mid), (3.5, top)):
            out.append((start + beat, 0.5, note + 12, 54))
    elif style == "waltz":
        # 圆舞曲：二拍三拍「嚓嚓」两下，第一拍留给低音
        for beat in (1, 2):
            out += [(start + beat, 0.6, note, 40) for note in (mid + 12, top + 12, low + 24)]
    elif style == "bossa":
        # 波萨诺瓦：两小节一组的切分，和弦带七音
        hits = (0, 1.5, 3) if bar % 2 == 0 else (0.5, 2)
        voicing = [mid + 12, top + 12, (sev if sev is not None else low + 12) + 12]
        for beat in hits:
            out += [(start + beat, 0.9, note, 42) for note in voicing]
    elif style == "stabs":
        # 迪斯科：反拍上短短地切一下和弦
        voicing = [mid + 12, top + 12, (sev if sev is not None else low + 12) + 12]
        for beat in (0.5, 1.5, 2.5, 3.5):
            out += [(start + beat, 0.22, note, 44) for note in voicing]
    elif style == "chorale":
        # 赞美诗：二分音符的整块和弦
        for beat in (0, 2):
            out += [(start + beat, 2.1, note, 44 if beat == 0 else 38) for note in (low, mid + 12, top + 12, low + 24)]
    elif style == "march":
        # 进行曲：二拍四拍「嚓」
        for beat in (1, 3):
            out += [(start + beat, 0.4, note, 40) for note in (mid + 12, top + 12)]
    else:
        # 稀稀拉拉：每小节开头一个轻轻的和弦
        out += [(start, meter + 0.5, note, 38) for note in (low + 12, top + 12, mid + 24)]
    return out


def bass_bar(style: str, start: float, meter: int, low: int, top: int, tonic: int) -> list[Note]:
    """低音一小节。"""
    if style == "cello":
        return [(start, meter + 0.1, low - 12, 56)]
    if style == "drone":
        # 一直按着主音，不跟和弦走；太低了大提琴拉不到，就往上挪八度
        root = tonic - 24
        while root < 36:
            root += 12
        return [(start, meter + 0.1, root, 54)]
    if style == "oompah":
        return [(start, 0.9, low - 12, 66)]
    if style == "bossa":
        return [(start, 1.4, low - 12, 64), (start + 1.5, 0.5, top - 12, 52), (start + 2, 1.4, low - 12, 60), (start + 3.5, 0.5, top - 12, 50)]
    if style == "octave":
        return [(start + step * 0.5, 0.4, low - 12 + (12 if step % 2 else 0), 66 if step % 2 == 0 else 54) for step in range(8)]
    if style == "country":
        return [(start, 0.9, low - 12, 66), (start + 2, 0.9, top - 24, 58)]
    # pizz：一拍和三拍
    return [(start, 1.5, low - 12, 70), (start + 2, 1.5, low - 12, 60)]


def groove_bar(style: str, start: float, meter: int, bar: int, random) -> list[Note]:
    """打击乐一小节。键号见 KIT：36 箱鼓低音、38 箱鼓高音、42/44 沙锤、54 铃鼓、62/64 风铃、65 木鱼、75 响棒、81 三角铁。"""
    out: list[Note] = []
    if style == "light":
        for step in range(meter * 2):
            out.append((start + step * 0.5, 0.25, 42 if step % 2 == 0 else 44, 40 if step % 2 == 0 else 28))
        out += [(start, 0.5, 36, 58), (start + 2.5, 0.5, 36, 44)]
    elif style == "folk":
        out += [(start, 0.5, 36, 60), (start + 2, 0.5, 36, 52)]
        out += [(start + beat, 0.25, 44, 32) for beat in (0.5, 1.5, 2.5, 3.5)]
    elif style == "dance":
        out += [(start + beat, 0.5, 36, 58) for beat in range(4)]
        out += [(start + beat + 0.5, 0.25, 54, 30) for beat in range(4)]
        out += [(start + beat + 0.25, 0.2, 44, 22) for beat in range(4)]
    elif style == "soft":
        out += [(start, 0.5, 36, 46), (start + 2, 0.25, 44, 30)]
        if bar % 4 == 0:
            out.append((start, 2, 64, 44))
    elif style == "waltz":
        out += [(start, 0.5, 36, 52), (start + 1, 0.25, 44, 28), (start + 2, 0.25, 44, 26)]
    elif style == "hyoshigi":
        # 梆子：两小节敲一下，偶尔连敲两下
        if bar % 2 == 0:
            out.append((start, 0.25, 75, 46))
            if bar % 8 == 6:
                out.append((start + 0.5, 0.25, 75, 38))
    elif style == "clock":
        out += [(start + beat, 0.2, 65, 24 if beat % 2 else 30) for beat in range(meter)]
        if bar % 4 == 0:
            out.append((start, 1, 81, 30))
    elif style == "maqsum":
        # 中东的 maqsum：咚 嗒 · 嗒 咚 · 嗒 ·
        out += [(start, 0.5, 36, 60), (start + 0.5, 0.25, 38, 44), (start + 1.5, 0.25, 38, 40), (start + 2, 0.5, 36, 54), (start + 3, 0.25, 38, 42)]
        out += [(start + 3.5, 0.25, 54, 26)]
    elif style == "bossa":
        # 3-2 的克拉维，沙锤八分音符很轻
        hits = (0, 1.5, 3) if bar % 2 == 0 else (1, 2)
        out += [(start + beat, 0.25, 75, 40) for beat in hits]
        out += [(start + step * 0.5, 0.2, 42 if step % 2 == 0 else 44, 24 if step % 2 == 0 else 18) for step in range(8)]
        out += [(start, 0.5, 36, 42), (start + 2.5, 0.5, 36, 34)]
    elif style == "trot":
        # 马蹄：哒哒、哒哒
        out += [(start + beat, 0.2, 65, vel) for beat, vel in ((0, 40), (0.75, 30), (2, 38), (2.75, 28))]
        out += [(start, 0.5, 36, 50), (start + 2, 0.5, 36, 42)]
    elif style == "march":
        out += [(start, 0.5, 36, 56), (start + 2, 0.5, 36, 50), (start + 1, 0.25, 54, 34), (start + 3, 0.25, 54, 32)]
        out += [(start + step * 0.5, 0.2, 44, 20) for step in range(8)]
    elif style == "drip":
        # 洞里：隔一阵一声轻轻的木鱼，八小节一阵风铃
        if random() < 0.6:
            out.append((start + int(random() * meter * 2) * 0.5, 0.2, 65, 18 + int(random() * 12)))
        if bar % 8 == 0:
            out.append((start, 2, 62, 36))
    elif style == "shimmer":
        if bar % 4 == 0:
            out.append((start, 2, 62 if bar % 8 == 0 else 64, 34))
    return out


def extra_bar(style: str, start: float, meter: int, bar: int, low: int, mid: int, top: int, scale: list[int], random) -> list[Note]:
    """每首自己的那一点点特色：浪花、灯塔的钟、对位旋律、手铃、竖琴刮奏。"""
    out: list[Note] = []
    if style == "counter" and bar % 2 == 0:
        # 大提琴对位：两小节一句，从三音慢慢走到根音
        out += [(start, meter, mid - 12, 50), (start + meter, meter, low - 12 + 12, 46)]
    elif style == "bell" and bar % 4 == 0:
        out.append((start, meter * 2, low + 24, 54))
    elif style in ("sparkle", "drips"):
        count = 1 if style == "drips" else (1 if random() < 0.6 else 2)
        for _ in range(count):
            note = random.choice([low + 12, mid + 12, top + 12, low + 24])
            out.append((start + int(random() * meter * 2) * 0.5, 1.5, note, 34 if style == "drips" else 40))
    elif style == "sweep" and bar % 4 == 3:
        # 竖琴从下往上刮一道，最后一拍刮完，落到下一小节
        notes = [note for note in scale if low <= note <= low + 30][:12]
        for k, note in enumerate(notes):
            out.append((start + meter - 1 + k / len(notes), 1.2, note, 30 + k * 2))
    return out


EXTRA_VOICE = {"waves": "kit", "counter": "cello", "bell": "chimes", "sparkle": "chimes", "drips": "chimes", "sweep": "harp"}


def one_loop(offset: float, song: dict, chords: list[str], melody: list[Note], random) -> dict[str, list[Note]]:
    """一圈 16 小节里每一轨弹什么，offset 是这一圈从第几拍开始。
    领奏、弦乐铺底、低音、伴奏、一点点打击乐，再加上每首自己的特色。都是轻的力度，没有敲得很脆的东西"""
    meter = song.get("meter", 4)
    tonic = song["tonic"] + TRANSPOSE
    steps = song.get("scale") or PENTA[song["mode"]]
    scale = sorted({tonic - 24 + octave * 12 + step for octave in range(5) for step in steps})
    tracks: dict[str, list[Note]] = {"lead": [], "pad": [], "comp": [], "bass": [], "drums": []}
    for style in song.get("extras", []):
        tracks[f"extra_{style}"] = []
    for bar, degree in enumerate(chords):
        low, mid, top = chord_notes(tonic, degree)
        sev = seventh(tonic, degree) if song.get("sevenths") else None
        start = offset + bar * meter
        # 弦乐组：每小节一个长和弦，慢慢起来，垫在底下
        tracks["pad"] += [(start, meter + 0.1, note + 12, 48) for note in (low, mid, top)]
        tracks["comp"] += comp_bar(song["comp"], start, meter, low, mid, top, sev, bar, scale)
        tracks["bass"] += bass_bar(song["bass"], start, meter, low, top, tonic)
        tracks["drums"] += groove_bar(song["groove"], start, meter, bar, random)
        for style in song.get("extras", []):
            if style == "waves":
                if bar % 4 == 2:
                    tracks["extra_waves"].append((start, 2, 64, 40))
                continue
            tracks[f"extra_{style}"] += extra_bar(style, start, meter, bar, low, mid, top, scale, random)
    tracks["lead"] = [(offset + beat, dur, note, vel) for beat, dur, note, vel in melody]
    return tracks


# 整体往下移几个半音：2026-11-14 用户说「音调还是有一点点高」
TRANSPOSE = -2


def humanize_notes(notes: list[Note], bpm: float, meter: int, role: str, rng: Seeded) -> list[Note]:
    """注入真人演奏的微时值呼吸感、和弦轻琶音与乐句力度弧线，彻底消除 MIDI 机械齐奏感。"""
    if not notes:
        return notes
    beats_per_sec = bpm / 60.0
    # 按同拍分组，让同时弹下的和弦（钢琴/竖琴/弦乐）带 12~18ms 的自然手指先后落键
    groups: dict[int, list[Note]] = {}
    for item in notes:
        slot = round(item[0] * 1000)
        groups.setdefault(slot, []).append(item)
    jitter_ms = {"lead": 14.0, "comp": 11.0, "bass": 8.0, "drums": 7.0, "pad": 18.0}.get(role, 12.0)
    phrase_len = float(meter * 2)
    out: list[Note] = []
    for slot in sorted(groups):
        chord = sorted(groups[slot], key=lambda n: n[2])
        # 同拍微偏移（秒）
        base_shift = (rng() * 2.0 - 1.0) * (jitter_ms / 1000.0) * beats_per_sec
        roll_step = (0.015 if role in ("comp", "lead") else 0.022 if role == "pad" else 0.0) * beats_per_sec
        for k, (beat, dur, note, vel) in enumerate(chord):
            new_beat = max(0.0, beat + base_shift + k * roll_step)
            # 两小节乐句呼吸弧线：句首略柔、句中渐展、句尾自然收轻
            phase = (beat % phrase_len) / phrase_len
            swell = math.sin(phase * math.pi)
            vel_delta = int((swell - 0.45) * (14 if role == "lead" else 8) + (rng() * 2.0 - 1.0) * 5)
            new_vel = max(24, min(108, vel + vel_delta))
            new_dur = dur
            if role == "lead":
                # 旋律音之间留出自然换气空隙，不贴边死撑
                new_dur = max(0.18, dur * (0.84 + rng() * 0.08))
            elif role == "comp":
                new_dur = max(0.16, dur * (0.90 + rng() * 0.08))
            out.append((new_beat, new_dur, note, new_vel))
    return out


def build_song(song: dict) -> dict[str, float]:
    slug = song["slug"]
    tonic = song["tonic"] + TRANSPOSE
    bpm = song["bpm"]
    meter = song.get("meter", 4)
    random = Seeded(song["seed"])
    chords = song.get("chords") or PROGRESSIONS[song["mode"]][int(random() * len(PROGRESSIONS[song["mode"]]))]
    slow = bpm < 92
    pool = song.get("pool") or ([3, 4] if slow else [0, 1, 2, 4])
    melody = write_melody(tonic, song.get("scale") or PENTA[song["mode"]], chords, meter, pool, random)
    # 长笛最低只到 C4，再低就发虚，这种时候旋律整体抬一个八度
    if song["lead"] == "flute" and tonic < 58:
        melody = [(beat, dur, note + 12, vel) for beat, dur, note, vel in melody]
    # 管乐略轻一些、钢琴和木质敲击饱满柔和
    vel_trim = 11 if song["lead"] in ("flute", "clarinet") else 6
    melody = [(beat, dur, note, max(32, vel - vel_trim)) for beat, dur, note, vel in melody]
    beats = BARS * meter
    length = beats * 60 / bpm
    # 连着渲三圈，取中间那一圈：它的开头带着上一圈的余音，接起来才没有缝
    tracks: dict[str, list[Note]] = {}
    for turn in range(3):
        for name, notes in one_loop(turn * beats, song, chords, melody, random).items():
            tracks.setdefault(name, []).extend(notes)
    # 彻底去掉最容易显电子合成味的弦乐长音 pad，全部由真实原声钢琴/竖琴/大提琴/木质乐器与真实厅堂混响自然托底
    tracks["pad"] = []
    # 给每条轨道注入人性化微演奏表现
    hum_rng = Seeded(song["seed"] * 31 + 7)
    for role in list(tracks):
        base_role = "extra" if role.startswith("extra_") else role
        tracks[role] = humanize_notes(tracks[role], bpm, meter, base_role, hum_rng)

    bass_voice = "cello" if song["bass"] in ("cello", "drone") else "pizz"
    instruments = {"lead": song["lead"], "pad": "strings", "comp": COMP_VOICE[song["comp"]], "bass": bass_voice, "drums": "kit"}
    parts: list[Part] = []
    part_roles: list[str] = []
    for name in ("lead", "pad", "comp", "bass", "drums"):
        if tracks.get(name):
            parts.append((instruments[name], tracks[name], GAINS[name]))
            part_roles.append(name)
    for style in song.get("extras", []):
        notes = tracks.get(f"extra_{style}")
        if notes:
            parts.append((EXTRA_VOICE[style], notes, GAINS["extra"] + (3.5 if style in ("waves", "counter") else 0.0)))
            part_roles.append("extra")

    # resolve() 可能把 kit 拆成多轨，因此按展开后的轨数映射 pan 和单轨滤镜
    pans: list[float] = []
    stem_filters: list[str] = []
    for (voice, notes, _), role in zip(parts, part_roles):
        count = len({item[2] for item in notes}) if voice == "kit" else 1
        for k in range(count):
            base_pan = PANS.get(role, 0.0)
            if voice == "kit" and count > 1:
                base_pan = max(-0.35, min(0.35, base_pan + (k - count * 0.5) * 0.09))
            pans.append(base_pan)
            if role == "pad":
                stem_filters.append(",lowpass=f=1850")
            elif voice in ("flute", "clarinet"):
                stem_filters.append(",equalizer=f=2800:t=q:w=1.4:g=-2.5,lowpass=f=4800")
            else:
                stem_filters.append("")

    is_cave = song.get("chain") == "cave"
    full = mix(
        f"bgm_{slug}_full",
        bpm,
        parts,
        CHAINS.get(song.get("chain", ""), MUSIC_CHAIN),
        pans=pans,
        stem_filters=stem_filters,
        reverb_ir="cave" if is_cave else "hall",
        reverb_wet=0.36 if is_cave else 0.22,
    )
    cut = WORK / f"bgm_{slug}_cut.wav"
    run(["ffmpeg", "-v", "error", "-y", "-ss", f"{length - BGM_PAD:.5f}", "-t", f"{length + BGM_PAD * 2:.5f}", "-i", str(full), "-c:a", "pcm_s16le", "-ac", "2", "-ar", str(RATE), str(cut)])
    run(["ffmpeg", "-v", "error", "-y", "-i", str(cut), "-c:a", "libmp3lame", "-b:a", "112k", str(WORK / f"bgm_{slug}.mp3")])
    samples = load(cut)
    edge = int(RATE * 0.05) * 2
    head = int(RATE * BGM_PAD) * 2
    tail = head + int(RATE * length) * 2
    logger.info(
        "配乐 %-11s 一圈 %.1f 秒，平均 %.1f dB，峰值 %.1f dB，循环点 %.1f / %.1f dB",
        slug, length, rms_db(samples), peak_db(samples), rms_db(samples[head : head + edge]), rms_db(samples[tail : tail + edge]),
    )
    return {"loopStart": BGM_PAD, "loopEnd": round(BGM_PAD + length, 5)}


def build_music(only: set[str] | None = None, old: dict | None = None) -> tuple[dict[str, dict[str, float]], dict[str, str]]:
    songs: dict[str, dict[str, float]] = {}
    scenes: dict[str, str] = {}
    for song in SONGS:
        slug = song["slug"]
        scenes[song["name"]] = slug
        if only and slug not in only and old and slug in old:
            songs[slug] = old[slug]
            continue
        songs[slug] = build_song(song)
    return songs, scenes


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if not mr.SFIZZ.exists():
        raise SystemExit(f"没有 {mr.SFIZZ}，先在 video-studio 里装好 sfizz")
    WORK.mkdir(parents=True, exist_ok=True)
    DEST.mkdir(parents=True, exist_ok=True)
    # 后面跟几首的短名就只重渲这几首，其余沿用上次的循环点
    only = set(sys.argv[1:]) or None
    target = DEST / "audio.json"
    previous = json.loads(target.read_text(encoding="utf8")) if target.exists() else {}
    prepare()
    ensure_irs()
    marks = build_effects()
    songs, scenes = build_music(only, previous.get("songs"))
    now = time.strftime("%Y%m%d%H%M")
    stamp = previous.get("stamp", now)
    # 每个场景配乐的主音（键号）：网页里把捡东西、进场景的声音移到这个调上，和音乐不打架
    keys = {song["name"]: song["tonic"] + TRANSPOSE for song in SONGS}
    target.write_text(json.dumps({"stamp": stamp, "version": now, "sfx": marks, "songs": songs, "scenes": scenes, "keys": keys}, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    for path in sorted(WORK.glob("*.mp3")):
        logger.info("%s  %d KB", path.name, path.stat().st_size // 1024)


if __name__ == "__main__":
    main()
