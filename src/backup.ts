/**
 * 备份与恢复：把书架 / 阅读历史 / 设置 / 已添加的源（含源代码与源设置）
 * 打包成一个 JSON 文件导出；导入时先校验格式再整体替换。
 * 注意备份里含源的 cookies 等本地数据，只应自己保管，不要外传。
 */
import {
  bookReaderSettings,
  replaceBookReaderSettings,
  replaceLocalData,
  sanitizeBookReaderSettings,
  settings,
  store,
  type AppSettings,
  type BookReaderSettings,
} from "./store";
import { bumpSources, replacePinnedSources, setSourceOrder, sourceOrderIds } from "./sources";
import {
  loadStoredSources,
  replaceStoredSources,
  sanitizeCookies,
  type StoredSource,
} from "./sources/venera";
import type { ReadingProgress, ShelfCategory, ShelfItem } from "./types";
import { downloads, replaceDownloads, type DownloadedChapter } from "./downloads";
import { applySourceRepoBackup, exportSourceRepoBackup } from "./sourceRepos";
import { readingStats, replaceReadingStats, type ReadingStats } from "./stats";
import { profileForBackup, replaceProfile, type LocalProfile } from "./profile";
import {
  replaceSavedSearches,
  sanitizeSavedSearches,
  savedSearches,
  type SavedSearch,
} from "./savedSearches";
import {
  reloadUpdateState,
  sanitizeUpdateFeed,
  updateFeed,
  UPDATE_FEED_KEY,
  UPDATE_SNAPSHOT_KEY,
  type UpdateFeedEntry,
} from "./updates";
import {
  exportLocalSeries,
  replaceLocalSeries,
  sanitizeLocalSeries,
} from "./local";
import {
  exportAiTranslations,
  replaceAiTranslations,
  sanitizeAiTranslations,
  type AiTranslationEntry,
} from "./aiTranslate";
import { bookmarks, replaceBookmarks, wordCounts, type Bookmark } from "./bookmarks";
import { exportRules, replaceAllRules } from "./replaceRules";
import { exportHttpTtsRules, replaceHttpTtsRules, type HttpTtsRule } from "./httpTts";
import { exportLegadoStates, replaceLegadoStates } from "./sources/legado";

export { UPDATE_SNAPSHOT_KEY };

export interface BackupFile {
  app: "manga-reader";
  type: "backup";
  version: 1;
  exportedAt: string;
  shelf: ShelfItem[];
  progress: Record<string, ReadingProgress>;
  settings: AppSettings;
  sources: StoredSource[];
  categories?: ShelfCategory[];
  downloads?: Record<string, DownloadedChapter>;
  updateSnapshot?: unknown;
  /** Feed 更新流条目（含已读标记）；旧备份没有 */
  updateFeed?: UpdateFeedEntry[];
  /** 阅读统计（时长/页数/话数/排行）；旧备份没有，恢复时保留本机 */
  readingStats?: ReadingStats;
  /** 本地账号（昵称/头像）；旧备份没有，恢复时保留本机 */
  profile?: LocalProfile;
  /** 已保存的源库（index.json）地址列表与当前源库；旧备份没有这几项 */
  sourceRepos?: string[];
  currentSourceRepo?: string;
  lastSourceUrl?: string;
  pinnedSources?: string[];
  /** 源自定义顺序（拖拽排序）；旧备份没有，恢复时保留本机/按置顶迁移 */
  sourceOrder?: string[];
  /** 每本独立阅读设置（模式/方向/滤镜覆盖）；旧备份没有，恢复时保留本机 */
  bookReaderSettings?: Record<string, BookReaderSettings>;
  /** 保存搜索（关键词+范围）；旧备份没有，恢复时保留本机 */
  savedSearches?: SavedSearch[];
  /** AI 译文缓存（不含接口配置与 Key，Key 只存本机）；旧备份没有，恢复时保留本机 */
  aiTranslations?: Record<string, AiTranslationEntry>;
  /** 本地书合集/系列收纳（只存 bookId 引用，书文件不在备份里）；旧备份没有，恢复时保留本机 */
  localSeries?: unknown;
  /** 小说书签（Legado Bookmark 字段）；旧备份没有，恢复时保留本机 */
  bookmarks?: Bookmark[];
  /** 章节字数缓存；旧备份没有 */
  chapterWordCounts?: Record<string, number>;
  /** 替换净化规则（Legado JSON 数组）；旧备份没有 */
  replaceRules?: unknown;
  /** 在线朗读引擎规则（Legado HttpTTS JSON 数组，用户自导入）；旧备份没有 */
  httpTtsRules?: HttpTtsRule[];
  /** Legado 源登录态/变量（bookSourceUrl -> state）；旧备份没有，恢复时保留本机 */
  legadoStates?: Record<string, unknown>;
}

export function buildBackup(): BackupFile {
  let updateSnapshot: unknown;
  try {
    const raw = localStorage.getItem(UPDATE_SNAPSHOT_KEY);
    updateSnapshot = raw ? JSON.parse(raw) : undefined;
  } catch {
    updateSnapshot = undefined;
  }
  return {
    app: "manga-reader",
    type: "backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    shelf: store.shelf,
    progress: store.progress,
    settings: { ...settings },
    sources: loadStoredSources(),
    categories: store.categories,
    downloads: { ...downloads },
    updateSnapshot,
    updateFeed: [...updateFeed.entries],
    readingStats: JSON.parse(JSON.stringify(readingStats)) as ReadingStats,
    profile: profileForBackup(),
    sourceOrder: [...sourceOrderIds()],
    bookReaderSettings: JSON.parse(JSON.stringify(bookReaderSettings)) as Record<
      string,
      BookReaderSettings
    >,
    savedSearches: JSON.parse(JSON.stringify(savedSearches)) as SavedSearch[],
    aiTranslations: exportAiTranslations(),
    localSeries: exportLocalSeries(),
    bookmarks: JSON.parse(JSON.stringify(bookmarks)) as Bookmark[],
    chapterWordCounts: { ...wordCounts },
    replaceRules: JSON.parse(exportRules()),
    httpTtsRules: exportHttpTtsRules(),
    legadoStates: exportLegadoStates(),
    ...exportSourceRepoBackup(),
  };
}

export function backupFileName(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `manga-reader-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function isStr(v: unknown): v is string {
  return typeof v === "string";
}
function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** 校验并解析备份文本；格式不对抛中文错误，不动现有数据。 */
export function parseBackup(text: string): BackupFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("文件不是有效的 JSON，无法导入。");
  }
  if (!isObj(raw)) throw new Error("备份格式不正确：根节点不是对象。");
  if (raw.app !== "manga-reader" || raw.type !== "backup") {
    throw new Error("这不是 Yomari 的备份文件（app/type 标记不匹配）。");
  }
  if (raw.version !== 1) {
    throw new Error(`不支持的备份版本：${String(raw.version)}（当前只支持 v1）。`);
  }
  if (!Array.isArray(raw.shelf)) throw new Error("备份格式不正确：shelf 不是数组。");
  for (const item of raw.shelf) {
    if (
      !isObj(item) || !isStr(item.sourceId) || !isStr(item.mangaId) ||
      !isStr(item.title) || !isNum(item.addedAt)
    ) {
      throw new Error("备份格式不正确：书架条目字段缺失。");
    }
  }
  if (!isObj(raw.progress)) throw new Error("备份格式不正确：progress 不是对象。");
  for (const p of Object.values(raw.progress)) {
    if (
      !isObj(p) || !isStr(p.sourceId) || !isStr(p.mangaId) ||
      !isStr(p.chapterId) || !isNum(p.pageIndex)
    ) {
      throw new Error("备份格式不正确：阅读进度字段缺失。");
    }
    // 历史页依赖的展示字段缺省补齐，避免排序/时间显示 NaN
    p.chapterTitle = isStr(p.chapterTitle) ? p.chapterTitle : "";
    p.updatedAt = isNum(p.updatedAt) ? Math.max(0, p.updatedAt) : 0;
    p.pageIndex = Math.max(0, Math.floor(p.pageIndex));
    for (const f of ["chapterIndex", "chapterTotal", "pageTotal"] as const) {
      if (p[f] !== undefined) {
        if (isNum(p[f])) p[f] = Math.max(0, Math.floor(p[f] as number));
        else delete p[f];
      }
    }
  }
  // 进度 key 按字段重算：key 与值不一致时历史删不掉/重复，统一成 sourceId:mangaId
  {
    const rekeyed: Record<string, unknown> = {};
    for (const p of Object.values(raw.progress) as Record<string, unknown>[]) {
      rekeyed[`${p.sourceId}:${p.mangaId}`] = p;
    }
    raw.progress = rekeyed;
  }
  if (!isObj(raw.settings)) throw new Error("备份格式不正确：settings 不是对象。");
  if (!Array.isArray(raw.sources)) throw new Error("备份格式不正确：sources 不是数组。");
  for (const s of raw.sources) {
    if (!isObj(s) || !isStr(s.key) || !isStr(s.name) || !isStr(s.code)) {
      throw new Error("备份格式不正确：漫画源字段缺失（key/name/code）。");
    }
    // 缺省字段补齐，避免旧备份/手改文件让源加载崩掉
    s.version = isStr(s.version) ? s.version : "";
    s.url = isStr(s.url) ? s.url : "";
    s.enabled = typeof s.enabled === "boolean" ? s.enabled : true;
    s.addedAt = isNum(s.addedAt) ? s.addedAt : Date.now();
    s.settings = isObj(s.settings) ? s.settings : {};
    s.data = isObj(s.data) ? s.data : {};
    s.cookies = isObj(s.cookies) ? s.cookies : {};
    if (typeof s.adult !== "boolean") delete s.adult;
    if (s.kind !== "legado") delete s.kind;
    if (s.type !== "novel" && s.type !== "comic") delete s.type;
    if (typeof s.webLoginUa !== "string") delete s.webLoginUa;
    s.cookies = sanitizeCookies(s.cookies);
  }
  if (raw.categories !== undefined) {
    if (!Array.isArray(raw.categories)) throw new Error("备份格式不正确：categories 不是数组。");
    for (const c of raw.categories) {
      if (!isObj(c) || !isStr(c.id) || !isStr(c.name)) {
        throw new Error("备份格式不正确：书架分类字段缺失。");
      }
      c.createdAt = isNum(c.createdAt) ? c.createdAt : Date.now();
      if (c.hidden !== true) delete c.hidden;
    }
  }
  if (raw.downloads !== undefined) {
    if (!isObj(raw.downloads)) {
      throw new Error("备份格式不正确：downloads 不是对象。");
    }
    // 逐条校验下载记录，坏记录直接丢弃（设置页读 pages.length 会崩）
    for (const [k, rec] of Object.entries(raw.downloads)) {
      const ok = isObj(rec) && isStr(rec.sourceId) && isStr(rec.mangaId) &&
        isStr(rec.chapterId) && Array.isArray(rec.pages) &&
        rec.pages.every((pg) => isObj(pg) && isStr(pg.url));
      if (!ok) delete raw.downloads[k];
      else {
        rec.mangaTitle = isStr(rec.mangaTitle) ? rec.mangaTitle : "";
        rec.chapterTitle = isStr(rec.chapterTitle) ? rec.chapterTitle : "";
        rec.downloadedAt = isNum(rec.downloadedAt) ? rec.downloadedAt : 0;
      }
    }
  }
  if (raw.sourceRepos !== undefined) {
    if (!Array.isArray(raw.sourceRepos) || raw.sourceRepos.some((u) => !isStr(u))) {
      throw new Error("备份格式不正确：sourceRepos 不是字符串数组。");
    }
  }
  if (raw.currentSourceRepo !== undefined && !isStr(raw.currentSourceRepo)) {
    throw new Error("备份格式不正确：currentSourceRepo 不是字符串。");
  }
  if (raw.lastSourceUrl !== undefined && !isStr(raw.lastSourceUrl)) {
    throw new Error("备份格式不正确：lastSourceUrl 不是字符串。");
  }
  if (raw.updateFeed !== undefined) {
    raw.updateFeed = sanitizeUpdateFeed(raw.updateFeed);
  }
  if (raw.readingStats !== undefined && !isObj(raw.readingStats)) {
    throw new Error("备份格式不正确：readingStats 不是对象。");
  }
  if (raw.bookReaderSettings !== undefined) {
    if (!isObj(raw.bookReaderSettings)) {
      throw new Error("备份格式不正确：bookReaderSettings 不是对象。");
    }
    raw.bookReaderSettings = sanitizeBookReaderSettings(raw.bookReaderSettings);
  }
  if (raw.savedSearches !== undefined) {
    if (!Array.isArray(raw.savedSearches)) {
      throw new Error("备份格式不正确：savedSearches 不是数组。");
    }
    raw.savedSearches = sanitizeSavedSearches(raw.savedSearches);
  }
  if (raw.aiTranslations !== undefined) {
    if (!isObj(raw.aiTranslations)) {
      throw new Error("备份格式不正确：aiTranslations 不是对象。");
    }
    raw.aiTranslations = sanitizeAiTranslations(raw.aiTranslations);
  }
  if (raw.localSeries !== undefined) {
    raw.localSeries = sanitizeLocalSeries(raw.localSeries);
  }
  if (raw.pinnedSources !== undefined) {
    if (!Array.isArray(raw.pinnedSources)) {
      throw new Error("备份格式不正确：pinnedSources 不是数组。");
    }
    raw.pinnedSources = raw.pinnedSources.filter(isStr);
  }
  if (raw.sourceOrder !== undefined) {
    if (!Array.isArray(raw.sourceOrder)) {
      throw new Error("备份格式不正确：sourceOrder 不是数组。");
    }
    raw.sourceOrder = raw.sourceOrder.filter(isStr);
  }
  if (raw.bookmarks !== undefined && !Array.isArray(raw.bookmarks)) {
    throw new Error("备份格式不正确：bookmarks 不是数组。");
  }
  if (raw.chapterWordCounts !== undefined) {
    if (!isObj(raw.chapterWordCounts)) throw new Error("备份格式不正确：chapterWordCounts 不是对象。");
    for (const [k, v] of Object.entries(raw.chapterWordCounts)) {
      if (!isNum(v) || v < 0) delete raw.chapterWordCounts[k];
      else raw.chapterWordCounts[k] = Math.floor(v);
    }
  }
  if (raw.httpTtsRules !== undefined && !Array.isArray(raw.httpTtsRules)) {
    throw new Error("备份格式不正确：httpTtsRules 不是数组。");
  }
  if (raw.legadoStates !== undefined && !isObj(raw.legadoStates)) {
    throw new Error("备份格式不正确：legadoStates 不是对象。");
  }
  if (raw.exportedAt !== undefined && !isStr(raw.exportedAt)) raw.exportedAt = "";
  return raw as unknown as BackupFile;
}

/** 应用已校验的备份：整体替换书架/历史/设置/源。
 *  逐项应用无真事务（localStorage 没有）：中途失败时明确报已恢复/未恢复哪几项，
 *  不能让用户以为没恢复、实际已半恢复。 */
export function applyBackup(backup: BackupFile) {
  const steps: [string, () => void][] = [
    ["书架/历史/设置", () => replaceLocalData({
      shelf: backup.shelf,
      progress: backup.progress,
      settings: backup.settings,
      categories: backup.categories, // 旧备份无分类时保留本机现有分类
    })],
    ["下载记录", () => replaceDownloads(backup.downloads ?? {})],
    ["源", () => replaceStoredSources(backup.sources)],
    ["源顺序/源库", () => {
      if (backup.sourceOrder) setSourceOrder(backup.sourceOrder);
      else if (backup.pinnedSources) replacePinnedSources(backup.pinnedSources);
      if (backup.sourceRepos !== undefined) {
        applySourceRepoBackup({
          sourceRepos: backup.sourceRepos,
          currentSourceRepo: backup.currentSourceRepo,
          lastSourceUrl: backup.lastSourceUrl,
        });
      }
    }],
    ["更新流", () => {
      if (backup.updateSnapshot !== undefined) {
        localStorage.setItem(UPDATE_SNAPSHOT_KEY, JSON.stringify(backup.updateSnapshot));
      }
      if (backup.updateFeed !== undefined) {
        localStorage.setItem(UPDATE_FEED_KEY, JSON.stringify(backup.updateFeed));
      }
    }],
  ];
  // 旧备份没有的项保留本机现有，不清空
  if (backup.readingStats !== undefined) steps.push(["阅读统计", () => replaceReadingStats(backup.readingStats!)]);
  if (backup.profile !== undefined) steps.push(["账号", () => replaceProfile(backup.profile)]);
  if (backup.bookReaderSettings !== undefined) steps.push(["每本阅读设置", () => replaceBookReaderSettings(backup.bookReaderSettings!)]);
  if (backup.savedSearches !== undefined) steps.push(["保存搜索", () => replaceSavedSearches(backup.savedSearches!)]);
  if (backup.aiTranslations !== undefined) steps.push(["AI 译文", () => replaceAiTranslations(backup.aiTranslations!)]);
  if (backup.localSeries !== undefined) steps.push(["本地系列", () => replaceLocalSeries(backup.localSeries)]);
  if (backup.bookmarks !== undefined) steps.push(["书签", () => replaceBookmarks(backup.bookmarks!)]);
  if (backup.chapterWordCounts !== undefined) steps.push(["章节字数", () => {
    for (const k of Object.keys(wordCounts)) delete wordCounts[k]; // 整体替换，不合并复活
    Object.assign(wordCounts, backup.chapterWordCounts);
  }]);
  if (backup.replaceRules !== undefined) steps.push(["替换规则", () => {
    replaceAllRules(JSON.stringify(backup.replaceRules)); // 整体替换，不是追加
  }]);
  if (backup.httpTtsRules !== undefined) steps.push(["朗读引擎", () => replaceHttpTtsRules(backup.httpTtsRules!)]);
  if (backup.legadoStates !== undefined) steps.push(["书源登录态", () => replaceLegadoStates(backup.legadoStates!)]);
  const done: string[] = [];
  for (const [name, fn] of steps) {
    try {
      fn();
      done.push(name);
    } catch (e) {
      reloadUpdateState();
      bumpSources();
      const rest = steps.slice(done.length).map(([n]) => n).join("、");
      throw new Error(
        `恢复中断：已恢复「${done.join("、") || "无"}」，未恢复「${rest}」。` +
        `原因：${e instanceof Error ? e.message : String(e)}。清理存储后可重新恢复整份备份。`);
    }
  }
  reloadUpdateState();
  bumpSources();
}
