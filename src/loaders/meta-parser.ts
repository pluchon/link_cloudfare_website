// 零 frontmatter Markdown 元信息解析器（纯函数，不依赖文件系统或 git）
//   标题   ← 第一个 # 一级标题
//   简介   ← 紧跟标题的 > 引用块
//   日期   ← 元信息区一行 date: 2026-10-27 [HH:mm]（按台北时间 +08:00 算）
//   标签   ← tags: [甲, 乙]（元信息区或文末均可，代码块内忽略）
//   仓库   ← github: https://github.com/甲/乙（多仓库逗号分隔，可带标签前缀）
//   视频   ← bilibili: https://www.bilibili.com/video/BV号/
//   伴奏   ← music: [歌名] https://…/歌曲名_时间戳.mp3
//   朗读   ← speech: [名称] https://…/篇名_时间戳.mp3
//   游玩   ← play: /game/xxx/（游戏集合专用）

export interface Repo {
  /** 多个仓库时用来区分的名字（前端 / 后端），只有一个仓库时为空 */
  label: string;
  url: string;
}

export interface Music {
  name: string;
  url: string;
}

export interface ParsedDoc {
  title: string;
  summary: string;
  tags: string[];
  repos: Repo[];
  video?: string;
  music?: Music;
  speech?: Music;
  play?: string;
  date?: Date;
  cover?: string;
  body: string;
}

export interface ParsedProfile {
  title: string;
  skills: string[];
  body: string;
}

export const DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})[-_]?/;

const RULE = /^(\*{3,}|-{3,}|_{3,})$/;
const IMAGE_ONLY = /^!\[[^\]]*\]\(\s*(\S+?)(?:\s+["'][^)]*)?\s*\)$/;
const ANY_IMAGE = /!\[[^\]]*\]\(\s*(\S+?)(?:\s+["'][^)]*)?\s*\)/;
const TOC = /^\[toc\]$/i;
const TAGS = /^tags\s*[:：]\s*\[(.*)\]\s*$/i;
const GITHUB = /^github\s*[:：]\s*(.+)$/i;
const REPO_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?/;
const BILIBILI = /^bilibili\s*[:：]\s*(.+)$/i;
const VIDEO_URL = /https:\/\/www\.bilibili\.com\/video\/\w+/;
const MUSIC = /^music\s*[:：]\s*(.+)$/i;
const MUSIC_URL = /https:\/\/\S+/;
const SPEECH = /^speech\s*[:：]\s*(.+)$/i;
const PLAY_LINE = /^play\s*[:：]\s*(\S+)\s*$/i;
const DATE_LINE = /^date\s*[:：]\s*(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?\s*$/i;

function pickDate(m: RegExpMatchArray): Date | undefined {
  const pad = (s: string | undefined) => (s ?? '0').padStart(2, '0');
  const d = new Date(`${m[1]}-${pad(m[2])}-${pad(m[3])}T${pad(m[4])}:${pad(m[5])}:00+08:00`);
  return Number.isNaN(d.valueOf()) ? undefined : d;
}

function splitTags(raw: string): string[] {
  return raw
    .split(/[,，、]/)
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

// 只认 github.com 下的仓库地址，别的一律丢掉：这个链接会直接渲染成页面上的外链
function splitRepos(raw: string): Repo[] {
  const repos: Repo[] = [];
  for (const part of raw.split(/[,，、]/)) {
    const url = part.match(REPO_URL)?.[0];
    if (!url) continue;
    const label = part
      .replace(url, '')
      .replace(/[[\]<>()（）:：]/g, '')
      .trim();
    repos.push({ label, url: url.replace(/\/$/, '') });
  }
  return repos;
}

// 只认 B 站的视频页，分享链接后面的追踪参数一律丢掉
function pickVideo(raw: string): string {
  const url = raw.match(VIDEO_URL)?.[0];
  return url ? `${url}/` : '';
}

function pickMusic(raw: string): Music | undefined {
  const url = raw.match(MUSIC_URL)?.[0];
  if (!url) return undefined;
  const label = raw.replace(url, '').trim();
  const file = decodeURIComponent(url.split('/').pop() ?? '').replace(/\.[^.]+$/, '');
  return { name: label || file.replace(/_\d+$/, ''), url };
}

function pickSpeech(raw: string): Music | undefined {
  const url = raw.match(MUSIC_URL)?.[0];
  if (!url) return undefined;
  const label = raw.replace(url, '').trim();
  return { name: label || '朗读音频', url };
}

interface MetaState {
  tags: string[];
  repos: Repo[];
  video: string;
  music?: Music;
  speech?: Music;
  play: string;
  date?: Date;
}

/** 统一解析一行元信息指令（无论是否包在 `>` 引用块内） */
function consumeMetaLine(text: string, state: MetaState): boolean {
  const tagged = text.match(TAGS);
  if (tagged) {
    if (!state.tags.length) state.tags = splitTags(tagged[1]);
    return true;
  }
  const repoLine = text.match(GITHUB);
  if (repoLine) {
    if (!state.repos.length) state.repos = splitRepos(repoLine[1]);
    return true;
  }
  const videoLine = text.match(BILIBILI);
  if (videoLine) {
    if (!state.video) state.video = pickVideo(videoLine[1]);
    return true;
  }
  const musicLine = text.match(MUSIC);
  if (musicLine) {
    state.music ??= pickMusic(musicLine[1]);
    return true;
  }
  const speechLine = text.match(SPEECH);
  if (speechLine) {
    state.speech ??= pickSpeech(speechLine[1]);
    return true;
  }
  const playLine = text.match(PLAY_LINE);
  if (playLine) {
    if (!state.play && /^(?:\/|https?:\/\/)/.test(playLine[1])) state.play = playLine[1];
    return true;
  }
  const dateLine = text.match(DATE_LINE);
  if (dateLine) {
    state.date ??= pickDate(dateLine);
    return true;
  }
  return false;
}

export function parseDoc(raw: string, fallbackTitle: string): ParsedDoc {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');

  let i = 0;
  // 万一还留着 frontmatter，整段跳过，不报错也不显示
  if (lines[0]?.trim() === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) i = end + 1;
  }

  let title = '';
  let summary = '';
  let cover = '';
  const meta: MetaState = {
    tags: [],
    repos: [],
    video: '',
    play: '',
  };

  for (; i < lines.length; i++) {
    const line = lines[i].trim();

    if (!line || RULE.test(line) || TOC.test(line)) continue;

    if (!title) {
      const h1 = line.match(/^#\s+(.+?)\s*$/);
      if (h1) {
        title = h1[1];
        continue;
      }
    }

    if (line.startsWith('>')) {
      const inner = line.replace(/^>\s?/, '').trim();
      if (consumeMetaLine(inner, meta)) continue;
      // 摘要只认第一段引用；再出现引用块说明正文已经开始了
      if (summary) break;
      summary = inner;
      continue;
    }

    if (consumeMetaLine(line, meta)) continue;

    const img = line.match(IMAGE_ONLY);
    if (img) {
      if (!cover && /^(?:\/|https?:\/\/)/.test(img[1])) cover = img[1];
      continue;
    }

    break;
  }

  // 正文里残留的 tags 行和 [toc] 一并清掉（代码块内保持原样）
  let fenced = false;
  const body = lines
    .slice(i)
    .filter((line) => {
      const t = line.trim();
      if (/^(```|~~~)/.test(t)) {
        fenced = !fenced;
        return true;
      }
      if (fenced) return true;
      if (TOC.test(t)) return false;
      return !TAGS.test(t.replace(/^>\s?/, ''));
    })
    .join('\n')
    .trim();

  // 元信息区没放图就退回正文第一张
  if (!cover) {
    const firstImg = body.match(ANY_IMAGE)?.[1] ?? '';
    if (/^(?:\/|https?:\/\/)/.test(firstImg)) cover = firstImg;
  }

  // 没写引用块就退回正文第一段，截一句话
  if (!summary) {
    for (const line of body.split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#') || t.startsWith('!') || t.startsWith('|')) continue;
      summary = t.replace(/[*_`>]/g, '').slice(0, 80);
      break;
    }
  }

  return {
    title: title || fallbackTitle,
    summary,
    tags: meta.tags,
    repos: meta.repos,
    video: meta.video || undefined,
    music: meta.music,
    speech: meta.speech,
    play: meta.play || undefined,
    date: meta.date,
    cover: cover || undefined,
    body,
  };
}

export function parseProfileDoc(raw: string, fallbackTitle: string): ParsedProfile {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  let skills: string[] = [];
  const kept: string[] = [];

  for (const line of lines) {
    const m = line
      .trim()
      .replace(/^>\s*/, '')
      .match(/^tags\s*[:：]\s*\[(.*)\]\s*$/i);
    if (m && !skills.length) {
      skills = m[1]
        .split(/[,，]/)
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean)
        .slice(0, 20);
      continue;
    }
    kept.push(line);
  }

  const body = kept.join('\n').trim();
  const title = body.match(/^#\s+(.+?)\s*$/m)?.[1] ?? fallbackTitle;

  return { title, skills, body };
}
