"""果冻 2048 的多变体治愈系 Q 弹音效精灵生成器。

混合两套真实录音采样：
1. Case Portman Audio — Cute & Cozy UI Audio Free Sample（真录温暖触感啵啵声、清脆水滴与互动反馈，Royalty-Free with Attribution）
2. VCSL 原声乐器采样库（CC0：肯尼亚卡林巴拇指琴、暖木马林巴、民谣竖琴、斯坦威三角钢琴，经 sfizz + 自然木质厅堂脉冲响应混音）

每个动作（pick / launch / bounce / merge / crit / dew）都准备 3～5 套音色各异的真实采样切片，
其中连续合成（merge）按 4 套不同音色家族 × 4 个真实音区锚点（C4 / F4 / A4 / D5）独立渲染，
网页端播放时随机轮换且不连重，只做 ±2 半音以内的微调，并叠加实时 Web Audio 软胶低频气泡共鸣，
彻底消除纯电子波形的廉价合成感，同时保持每一次触碰、弹射、借壁与连击都清脆鲜活、Q 弹治愈。

用法：
    py -3.14 scripts/game-audio/jelly.py
    py -3.14 scripts/game-audio/upload.py --game jelly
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
STEINWAY = VCSL / "Chordophones" / "Zithers" / "Grand Piano, Steinway B" / "NoSus"
COZY_SFX = Path(
    os.environ.get(
        "COZY_SFX_DIR",
        ROOT.parent / "artificial_store" / "Cute & Cozy UI Audio Free Sample" / "Sounds",
    )
)

WORK = Path(__file__).resolve().parent / "out" / "jelly"
DEST = ROOT / "src" / "game" / "jelly"

RATE = 44100
GAP = 0.14
LEVEL = -14.0

Note = tuple[float, float, int, int]
Part = tuple[str, list[Note], float]

PITCHED = {
    "kalimba": (VCSL / "Idiophones" / "Plucked Idiophones" / "Kalimba, Kenya", r"_([A-G][#b]?\d)_k\d+", 0.75, "B3", "", 0.0),
    "marimba": (STRUCK / "Marimba", r"_([A-G][#b]?\d)_med_", 0.65, "C4", "", 0.0),
    "harp": (VCSL / "Chordophones" / "Composite Chordophones" / "Folk Harp", r"_([A-G][#b]?\d)_v3_", 1.1, "C4", "", 0.0),
    "piano": (STEINWAY, r"_Close_([A-G][#b]?\d)_vl", 1.1, "C4", "_vl2_", 0.0),
}

VOICES: dict[str, tuple[Path, float]] = {}
IR_PATH: Path | None = None


def key(name: str) -> int:
    return mr.note_number(name)


def run(command: list[str]) -> None:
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
    top = max((abs(v) for v in samples), default=0)
    return 20 * math.log10(max(top, 1) / 32768)


def rms_db(samples: array.array) -> float:
    if not samples:
        return -120.0
    mean = (sum(v * v for v in samples) / len(samples)) ** 0.5
    return 20 * math.log10(max(mean, 1) / 32768)


def sfizz(sfz: Path, midi: Path, wav: Path) -> None:
    run([str(mr.SFIZZ), "--sfz", str(sfz), "--midi", str(midi), "--wav", str(wav), "--samplerate", str(RATE), "--quality", "3", "--polyphony", "32"])


def measure(name: str, sfz: Path, note: int) -> float:
    midi = mr.write_midi(WORK / f"cal_{name}.mid", 120, [[(0, 1, note, 100)]])
    raw = WORK / f"cal_{name}_raw.wav"
    sfizz(sfz, midi, raw)
    wav = WORK / f"cal_{name}.wav"
    run(["ffmpeg", "-v", "error", "-y", "-i", str(raw), "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(wav)])
    return LEVEL - peak_db(load(wav))


def build_room_ir(path: Path) -> Path:
    """短促干净的木质小房间脉冲响应，给原声乐器一点立体空气感而不拖泥带水。"""
    frames = int(RATE * 0.65)
    predelay = int(RATE * 0.008)
    raw = array.array("h", [0] * (frames * 2))
    taps = [(0.009, 0.30, 0.16), (0.017, 0.15, 0.27), (0.026, 0.20, 0.12), (0.039, 0.11, 0.18)]
    for sec, gl, gr in taps:
        idx = predelay + int(sec * RATE)
        if 0 <= idx < frames:
            raw[idx * 2] = int(32767 * gl * 0.42)
            raw[idx * 2 + 1] = int(32767 * gr * 0.42)
    seed = 20487
    l_lp = 0.0
    r_lp = 0.0
    for i in range(predelay, frames):
        t = (i - predelay) / RATE
        env = math.exp(-t / 0.16)
        seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
        wl = (seed / 0x80000000) - 1.0
        seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
        wr = (seed / 0x80000000) - 1.0
        l_lp = 0.68 * l_lp + 0.32 * wl
        r_lp = 0.68 * r_lp + 0.32 * wr
        sl = raw[i * 2] / 32767.0 + l_lp * env * 0.28
        sr = raw[i * 2 + 1] / 32767.0 + r_lp * env * 0.28
        raw[i * 2] = max(-32767, min(32767, int(sl * 32767)))
        raw[i * 2 + 1] = max(-32767, min(32767, int(sr * 32767)))
    tmp = WORK / "ir_room_raw.wav"
    save(tmp, raw)
    run([
        "ffmpeg", "-v", "error", "-y", "-i", str(tmp),
        "-af", "highpass=f=140,lowpass=f=4200,afade=t=out:st=0.48:d=0.17",
        "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(path),
    ])
    return path


def prepare() -> None:
    global IR_PATH
    if not COZY_SFX.exists():
        raise SystemExit(f"找不到真录音效目录：{COZY_SFX}")
    for name, (folder, pattern, release, probe, prefer, attack) in PITCHED.items():
        if not folder.exists():
            raise SystemExit(f"找不到原声采样目录：{folder}")
        sfz = mr.sfz_from_notes(
            folder,
            WORK / f"{name}.sfz",
            pattern=pattern,
            prefer=prefer,
            extra=f"ampeg_attack={attack} ampeg_release={release} amp_veltrack=70",
        )
        trim = measure(name, sfz, key(probe))
        VOICES[name] = (sfz, trim)
        logger.info("校准 %-8s 补 %+.1f dB", name, trim)
    IR_PATH = build_room_ir(WORK / "ir_room.wav")


def render_parts(name: str, parts: list[Part], reverb_wet: float = 0.14) -> Path:
    inputs: list[str] = []
    labels: list[str] = []
    for i, (inst, notes, gain_db) in enumerate(parts):
        sfz, trim = VOICES[inst]
        midi = mr.write_midi(WORK / f"{name}_p{i}.mid", 120, [notes])
        raw = WORK / f"{name}_p{i}.wav"
        sfizz(sfz, midi, raw)
        inputs += ["-i", str(raw)]
        labels.append(f"[{i}:a]aformat=sample_fmts=flt,volume={gain_db + trim:.2f}dB[a{i}];")
    joined = "".join(labels) + "".join(f"[a{i}]" for i in range(len(parts))) + f"amix=inputs={len(parts)}:normalize=0"
    if IR_PATH and reverb_wet > 0:
        ir_idx = len(parts)
        inputs += ["-i", str(IR_PATH)]
        graph = (
            f"{joined},asplit[dry][ws];"
            f"[ws][{ir_idx}:a]afir=dry=0:wet=1:gtype=peak[wet];"
            f"[dry][wet]amix=inputs=2:weights='1 {reverb_wet:.3f}':normalize=0,highpass=f=110,lowpass=f=6800"
        )
    else:
        graph = f"{joined},highpass=f=110,lowpass=f=6800"
    out = WORK / f"{name}_inst.wav"
    run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", graph, "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(out)])
    return out


def shape(samples: array.array, target_db: float, longest: float, fade_sec: float = 0.045) -> array.array:
    frames = len(samples) // 2
    loud = [max(abs(samples[i * 2]), abs(samples[i * 2 + 1])) for i in range(frames)]
    peak = max(loud) if loud else 0
    if peak == 0:
        raise SystemExit("渲染出静音切片，请检查输入采样")
    floor = peak * 10 ** (-42 / 20)
    first = next(i for i, v in enumerate(loud) if v > floor)
    last = max(i for i, v in enumerate(loud) if v > floor)
    first = max(0, first - int(RATE * 0.003))
    last = min(frames - 1, last + int(RATE * 0.035), first + int(RATE * longest))
    gain = 32767 * 10 ** (target_db / 20) / peak
    fade = max(1, int(RATE * fade_sec))
    out = array.array("h")
    for i in range(first, last + 1):
        ramp = min(1.0, (last - i) / fade)
        for ch in (0, 1):
            out.append(max(-32767, min(32767, int(samples[i * 2 + ch] * gain * ramp))))
    return out


def trim_cozy(tag: str, filename: str, af_chain: str, max_dur: float) -> Path:
    """先把真录 WAV 前后长静音裁掉并调色，保证起点瞬态跟原声乐器毫秒级对齐。"""
    src = COZY_SFX / filename
    raw_wav = WORK / f"{tag}_cozy_raw.wav"
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-af", af_chain, "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(raw_wav)])
    trimmed = shape(load(raw_wav), -6.0, max_dur, fade_sec=0.035)
    out = WORK / f"{tag}_cozy.wav"
    save(out, trimmed)
    return out


def render_hybrid(
    name: str,
    cozy_layers: list[tuple[str, str, float, float, int]],
    inst_parts: list[Part] | None,
    inst_gain_db: float,
    target_db: float,
    longest: float,
    reverb_wet: float = 0.14,
) -> array.array:
    """把 1～2 层真录 Cozy 触感啵啵声与原声乐器精准叠混：
    cozy_layers: [(wav文件名, ffmpeg滤镜, 裁切上限秒, 相对增益dB, 延迟毫秒)]
    """
    inputs: list[str] = []
    nodes: list[str] = []
    idx = 0
    for j, (fname, af, cap, g_db, delay_ms) in enumerate(cozy_layers):
        c_wav = trim_cozy(f"{name}_c{j}", fname, af, cap)
        inputs += ["-i", str(c_wav)]
        delay_f = f",adelay={delay_ms}|{delay_ms}" if delay_ms > 0 else ""
        nodes.append(f"[{idx}:a]aformat=sample_fmts=flt,volume={g_db:.2f}dB{delay_f}[s{idx}];")
        idx += 1
    if inst_parts:
        i_wav = render_parts(name, inst_parts, reverb_wet=reverb_wet)
        inputs += ["-i", str(i_wav)]
        nodes.append(f"[{idx}:a]aformat=sample_fmts=flt,volume={inst_gain_db:.2f}dB[s{idx}];")
        idx += 1
    mix_in = "".join(f"[s{k}]" for k in range(idx))
    graph = "".join(nodes) + f"{mix_in}amix=inputs={idx}:normalize=0,highpass=f=95,lowpass=f=7200"
    out = WORK / f"{name}_final.wav"
    run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", graph, "-ar", str(RATE), "-ac", "2", "-c:a", "pcm_s16le", str(out)])
    return shape(load(out), target_db, longest)


def build_all() -> dict[str, list[float]]:
    specs: list[tuple[str, array.array]] = []

    # 1. 轻触拿起（4 套清脆软糯的水珠/软垫触碰变体）
    specs.append((
        "pick0",
        render_hybrid(
            "pick0",
            [("Highlight.wav", "equalizer=f=360:t=q:w=1.1:g=2.0,lowpass=f=6400", 0.22, 0.0, 0)],
            None, 0.0, -9.5, 0.20,
        ),
    ))
    specs.append((
        "pick1",
        render_hybrid(
            "pick1",
            [("Clicked_Out.wav", "asetrate=44100*0.88,aresample=44100,equalizer=f=310:t=q:w=1.1:g=1.8,lowpass=f=5600", 0.18, 0.0, 0)],
            None, 0.0, -9.5, 0.18,
        ),
    ))
    specs.append((
        "pick2",
        render_hybrid(
            "pick2",
            [("Clicked_In.wav", "asetrate=44100*1.05,aresample=44100,equalizer=f=300:t=q:w=1.1:g=2.0,lowpass=f=5800", 0.22, 0.0, 0)],
            None, 0.0, -9.5, 0.20,
        ),
    ))
    specs.append((
        "pick3",
        render_hybrid(
            "pick3",
            [("Menu_Close.wav", "asetrate=44100*1.08,aresample=44100,equalizer=f=320:t=q:w=1.1:g=1.8,lowpass=f=6000", 0.16, 0.0, 0)],
            None, 0.0, -9.5, 0.16,
        ),
    ))

    # 2. 松手弹射（5 套富有弹性的 Q 弹啵咻变体）
    specs.append((
        "launch0",
        render_hybrid(
            "launch0",
            [("Clicked_Out.wav", "asetrate=44100*1.03,aresample=44100,equalizer=f=310:t=q:w=1.1:g=1.8,lowpass=f=6400", 0.28, 0.0, 0)],
            None, 0.0, -8.2, 0.28,
        ),
    ))
    specs.append((
        "launch1",
        render_hybrid(
            "launch1",
            [("Menu_Open.wav", "asetrate=44100*1.05,aresample=44100,equalizer=f=290:t=q:w=1.1:g=1.8,lowpass=f=6200", 0.30, 0.0, 0)],
            None, 0.0, -8.0, 0.30,
        ),
    ))
    specs.append((
        "launch2",
        render_hybrid(
            "launch2",
            [("Unpause.wav", "asetrate=44100*1.02,aresample=44100,equalizer=f=320:t=q:w=1.1:g=1.6,lowpass=f=6200", 0.30, 0.0, 0)],
            None, 0.0, -8.0, 0.30,
        ),
    ))
    specs.append((
        "launch3",
        render_hybrid(
            "launch3",
            [
                ("Menu_Close.wav", "asetrate=44100*0.96,aresample=44100,equalizer=f=290:t=q:w=1.1:g=1.8,lowpass=f=5800", 0.14, -1.0, 0),
                ("Clicked_Out.wav", "asetrate=44100*1.10,aresample=44100,lowpass=f=6400", 0.20, 0.0, 22),
            ],
            [("kalimba", [(0.02, 0.30, key("G4"), 76)], 0.0)],
            -7.5, -8.0, 0.28, reverb_wet=0.08,
        ),
    ))
    specs.append((
        "launch4",
        render_hybrid(
            "launch4",
            [("Unlock.wav", "asetrate=44100*1.04,aresample=44100,equalizer=f=320:t=q:w=1.1:g=1.5,lowpass=f=6400", 0.32, 0.0, 0)],
            [("harp", [(0.02, 0.35, key("G4"), 78)], 0.0)],
            -8.5, -7.8, 0.34, reverb_wet=0.10,
        ),
    ))

    # 3. 井壁反弹（4 套真录清脆碰撞 + 不同原声敲击/拨弦基音 C5，运行时按连弹与重量移调）
    specs.append((
        "bounce0",
        render_hybrid(
            "bounce0",
            [("Clicked_In.wav", "asetrate=44100*1.10,aresample=44100,lowpass=f=6400", 0.20, 0.0, 0)],
            [("kalimba", [(0.0, 0.36, key("C5"), 88)], 0.0)],
            -4.2, -7.8, 0.32, reverb_wet=0.10,
        ),
    ))
    specs.append((
        "bounce1",
        render_hybrid(
            "bounce1",
            [("Clicked_Out.wav", "asetrate=44100*1.08,aresample=44100,lowpass=f=6400", 0.22, 0.0, 0)],
            [("marimba", [(0.0, 0.34, key("C5"), 90)], 0.0)],
            -4.0, -7.8, 0.32, reverb_wet=0.10,
        ),
    ))
    specs.append((
        "bounce2",
        render_hybrid(
            "bounce2",
            [("Highlight.wav", "asetrate=44100*1.04,aresample=44100,lowpass=f=6600", 0.22, 0.0, 0)],
            [("harp", [(0.0, 0.38, key("C5"), 86)], 0.0)],
            -4.5, -7.8, 0.34, reverb_wet=0.12,
        ),
    ))
    specs.append((
        "bounce3",
        render_hybrid(
            "bounce3",
            [("Lock.wav", "asetrate=44100*1.12,aresample=44100,highpass=f=170,lowpass=f=5800", 0.22, -1.0, 0)],
            [("piano", [(0.0, 0.36, key("C5"), 86)], 0.0)],
            -3.8, -7.8, 0.34, reverb_wet=0.10,
        ),
    ))

    # 4. 融合升级（4 套截然不同的 Q 弹真录 + 原声家族 × 4 个真实音高锚点 C4 / F4 / A4 / D5）
    # 锚点对应半音 [0, 5, 9, 14]：气泡触感层保持在圆润饱满的甜区（0.93～1.06），真实音高攀升交给原声乐器，高连击也不尖细发飘
    anchors = [("C4", "C5", 0.93), ("F4", "F5", 0.98), ("A4", "A5", 1.02), ("D5", "A5", 1.06)]
    for idx, (root_note, top_note, cozy_rate) in enumerate(anchors):
        # 家族 A：Q 弹气泡软弹 × 民谣竖琴双音
        specs.append((
            f"merge_a{idx}",
            render_hybrid(
                f"merge_a{idx}",
                [
                    ("Menu_Open.wav", f"asetrate=44100*{cozy_rate:.3f},aresample=44100,equalizer=f=300:t=q:w=1.1:g=1.6,lowpass=f=6400", 0.26, -0.5, 0),
                    ("Highlight.wav", f"asetrate=44100*{cozy_rate * 1.04:.3f},aresample=44100,lowpass=f=6600", 0.16, -3.5, 14),
                ],
                [("harp", [(0.0, 0.55, key(root_note), 90), (0.045, 0.48, key(top_note), 74)], 0.0)],
                -3.8, -6.8, 0.48, reverb_wet=0.15,
            ),
        ))
        # 家族 B：温润软垫轻扣 × 肯尼亚卡林巴拇指琴
        specs.append((
            f"merge_b{idx}",
            render_hybrid(
                f"merge_b{idx}",
                [
                    ("Menu_Close.wav", f"asetrate=44100*{cozy_rate * 1.02:.3f},aresample=44100,equalizer=f=310:t=q:w=1.1:g=1.8,lowpass=f=5800", 0.16, 0.0, 0),
                    ("Clicked_In.wav", f"asetrate=44100*{cozy_rate * 1.08:.3f},aresample=44100,lowpass=f=6200", 0.16, -2.2, 12),
                ],
                [("kalimba", [(0.0, 0.52, key(root_note), 92), (0.04, 0.42, key(top_note), 72)], 0.0)],
                -3.0, -6.8, 0.46, reverb_wet=0.14,
            ),
        ))
        # 家族 C：清脆松手弹扣 × 暖木马林巴
        specs.append((
            f"merge_c{idx}",
            render_hybrid(
                f"merge_c{idx}",
                [
                    ("Clicked_Out.wav", f"asetrate=44100*{cozy_rate * 1.02:.3f},aresample=44100,lowpass=f=6400", 0.20, 0.0, 0),
                    ("Unpause.wav", f"asetrate=44100*{cozy_rate:.3f},aresample=44100,lowpass=f=6000", 0.24, -4.0, 18),
                ],
                [("marimba", [(0.0, 0.46, key(root_note), 92), (0.038, 0.40, key(top_note), 76)], 0.0)],
                -3.0, -6.8, 0.46, reverb_wet=0.13,
            ),
        ))
        # 家族 D：晶莹玻璃木铃 × 斯坦威钢琴 + 竖琴泛音
        specs.append((
            f"merge_d{idx}",
            render_hybrid(
                f"merge_d{idx}",
                [
                    ("Highlight.wav", f"asetrate=44100*{cozy_rate * 1.04:.3f},aresample=44100,lowpass=f=6800", 0.18, 0.0, 0),
                    ("Confirm.wav", f"asetrate=44100*{cozy_rate * 0.98:.3f},aresample=44100,lowpass=f=6200", 0.30, -3.2, 10),
                ],
                [
                    ("piano", [(0.0, 0.50, key(root_note), 88)], 0.0),
                    ("harp", [(0.03, 0.46, key(top_note), 72)], -4.0),
                ],
                -3.6, -6.8, 0.48, reverb_wet=0.15,
            ),
        ))

    # 5. 借壁暴击合成与高连击彩蛋叠音（3 套清脆欢快祝贺尾音）
    specs.append((
        "crit0",
        render_hybrid(
            "crit0",
            [("Confirm.wav", "equalizer=f=320:t=q:w=1.1:g=1.4,lowpass=f=6600", 0.46, 0.0, 0)],
            [("harp", [(0.02, 0.42, key("G4"), 80), (0.09, 0.52, key("C5"), 86), (0.16, 0.56, key("E5"), 82)], 0.0)],
            -5.0, -7.2, 0.52, reverb_wet=0.16,
        ),
    ))
    specs.append((
        "crit1",
        render_hybrid(
            "crit1",
            [("Unlock.wav", "equalizer=f=300:t=q:w=1.1:g=1.5,lowpass=f=6600", 0.44, 0.0, 0)],
            [("kalimba", [(0.02, 0.40, key("A4"), 82), (0.09, 0.48, key("D5"), 88)], 0.0)],
            -4.8, -7.2, 0.48, reverb_wet=0.15,
        ),
    ))
    specs.append((
        "crit2",
        render_hybrid(
            "crit2",
            [
                ("Clicked_Out.wav", "asetrate=44100*1.06,aresample=44100,equalizer=f=320:t=q:w=1.1:g=1.5,lowpass=f=6500", 0.22, 0.0, 0),
                ("Highlight.wav", "asetrate=44100*1.12,aresample=44100,lowpass=f=6800", 0.16, -2.0, 48),
            ],
            [("marimba", [(0.01, 0.36, key("G4"), 84), (0.07, 0.42, key("C5"), 88), (0.13, 0.48, key("E5"), 84)], 0.0)],
            -4.0, -7.2, 0.50, reverb_wet=0.15,
        ),
    ))

    # 6. 凝露水滴催化升级（3 套晶莹清透的水露铃音）
    specs.append((
        "dew0",
        render_hybrid(
            "dew0",
            [("Currency.wav", "equalizer=f=340:t=q:w=1.1:g=1.5,lowpass=f=6800", 0.55, 0.0, 0)],
            [("harp", [(0.02, 0.50, key("C5"), 82), (0.08, 0.55, key("E5"), 84), (0.15, 0.65, key("G5"), 88)], 0.0)],
            -5.2, -7.0, 0.62, reverb_wet=0.18,
        ),
    ))
    specs.append((
        "dew1",
        render_hybrid(
            "dew1",
            [("Currency.wav", "asetrate=44100*0.92,aresample=44100,lowpass=f=6600", 0.55, 0.0, 0)],
            [("kalimba", [(0.02, 0.46, key("D5"), 84), (0.09, 0.56, key("A5"), 86)], 0.0)],
            -4.8, -7.0, 0.60, reverb_wet=0.18,
        ),
    ))
    specs.append((
        "dew2",
        render_hybrid(
            "dew2",
            [("Success.wav", "equalizer=f=300:t=q:w=1.1:g=1.4,lowpass=f=6600", 0.68, -0.5, 0)],
            [("harp", [(0.04, 0.55, key("G4"), 78), (0.11, 0.65, key("D5"), 84)], 0.0)],
            -5.8, -7.2, 0.68, reverb_wet=0.18,
        ),
    ))

    sprite = array.array("h")
    gap = array.array("h", [0] * (int(RATE * GAP) * 2))
    marks: dict[str, list[float]] = {}
    sprite.extend(gap)
    for name, clip in specs:
        start_s = round(len(sprite) / 2 / RATE, 4)
        dur_s = round(len(clip) / 2 / RATE, 4)
        marks[name] = [start_s, dur_s]
        logger.info("音效 %-10s 起点 %6.3fs  长 %.3fs  RMS %.1f dB", name, start_s, dur_s, rms_db(clip))
        sprite.extend(clip)
        sprite.extend(gap)

    wav_out = WORK / "sfx.wav"
    mp3_out = WORK / "sfx.mp3"
    save(wav_out, sprite)
    run(["ffmpeg", "-v", "error", "-y", "-i", str(wav_out), "-c:a", "libmp3lame", "-q:a", "4", str(mp3_out)])
    return marks


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    if not mr.SFIZZ.exists():
        raise SystemExit(f"没有 {mr.SFIZZ}，请检查 video-studio 工具目录")
    WORK.mkdir(parents=True, exist_ok=True)
    DEST.mkdir(parents=True, exist_ok=True)
    target = DEST / "audio.json"
    previous = json.loads(target.read_text(encoding="utf8")) if target.exists() else {}
    prepare()
    marks = build_all()
    now = time.strftime("%Y%m%d%H%M")
    stamp = previous.get("stamp", now)
    payload = {
        "stamp": stamp,
        "version": now,
        "attribution": "Case Portman Audio (Cute & Cozy UI Audio Free Sample) & VCSL (CC0)",
        "sfx": marks,
        "songs": {},
    }
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    mp3_out = WORK / "sfx.mp3"
    logger.info("已生成 %s (%d KB) 与 %s", mp3_out, mp3_out.stat().st_size // 1024, target)


if __name__ == "__main__":
    main()
