import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  App as McpApp,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crop,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Flame,
  Folder,
  FolderOpen,
  Layers,
  LayoutGrid,
  Moon,
  PanelLeft,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SkipForward,
  Sparkles,
  SquareCheck,
  Sun,
  Target,
  Trash2,
} from 'lucide-react';
import { MathMarkdown } from './MathMarkdown';
import { BatchDraftStatus, BatchSelectionCheckbox, BatchStudyDialog, BatchTreeChevron } from './BatchStudy';
import { useBatchDraft } from './useBatchDraft';
import { StudyVisual, type StudyVisualData } from './StudyVisual';
import type {
  BootstrapPayload,
  CourseFile,
  ExamItem,
  MistakeCard,
  PomodoroStats,
  RenderedPage,
  SavedModulesResponse,
  StudyModule,
  StudyNote,
  SyncPollResponse,
  TeachingModeKey,
} from './types';

type TabKey = 'slides' | 'mistakes' | 'review' | 'overview';
type SlideViewMode = 'reader' | 'modular';

const TEACHING_MODES: Array<{ key: TeachingModeKey; label: string; tip: string }> = [
  { key: 'intuition', label: '直觉沉浸', tip: '自然贯通讲述：融合几何/物理图像、逐符号零跳步推导、原课件例题与本质易错辨析' },
  { key: 'story', label: '故事脉络', tip: '沿着科学史或工程现实问题的演进脉络自然展开，同时保留全部严密推导与例题' },
  { key: 'exam', label: '考场通关', tip: '侧重题型识别条件、严格前提边界、完整采分推导与常见失误辨析' },
  { key: 'socratic', label: '苏格拉底', tip: '不一口气灌输，按小步追问带你亲手把结论推出来，卡壳时给清晰思路扶梯' },
];

function buildModePromptBlock(mode: TeachingModeKey, scope: 'module' | 'page'): string {
  const sharedStyleRules =
    `【行文硬性要求】\n` +
    `- 禁止把教学方法名词当成大标题（严禁出现「悬念痛点开场」「3Blue1Brown 画面类比」「双重编码图示」「零跳步逐符号推导」「考场避坑口诀」「费曼检验」这类模板标签），也完全不要编造任何顺口溜或口诀。\n` +
    `- 按知识本身的逻辑一气呵成自然往下讲；只在转入新主题或原课件例题时，用贴合学科本身的简短小标题并注明对应页码（例如「### 从曲顶柱体到二重积分（P2–P4）」「### 例题：交换积分次序（P9）」），行文中自然标明讲到了哪一页即可。\n` +
    `- 内容必须细致、有深度、不跳步：每个符号的物理/几何含义、隐含前提、适用边界以及每一步变形背后的动机都要讲清，并结合原课件例题（标注页码）完整走通演算；把真正容易混淆的概念辨析自然融在推导和例题里。\n` +
    `- 仅在逻辑关系确实较复杂时才顺手画 1 张精炼的 Mermaid 图辅助理解，不要为了画图而硬凑。\n`;

  if (mode === 'story') {
    return (
      sharedStyleRules +
      `\n【本次讲述视角：故事脉络】\n` +
      `请沿着真实科学史、工程难题或自然现象的演进脉络，把这一${scope === 'module' ? '模块' : '页'}贯通讲透：先自然带出当年人们遇到的具体困难，再顺势过渡到严格定义、逐符号零跳步推导与原课件例题的完整求解。讲完后用 1 个直击本质的思考题收尾（先不剧透答案），并简短问我是否保存本地笔记${scope === 'module' ? '或继续下一模块' : ''}。`
    );
  }
  if (mode === 'exam') {
    return (
      sharedStyleRules +
      `\n【本次讲述视角：考场通关】\n` +
      `请从高校考试命题与严密求解的视角自然贯通讲解这一${scope === 'module' ? '模块' : '页'}：讲清拿到题目时依据什么特征选择方法、公式成立的必备前提与边界条件、每一步不能省的关键采分推导，完整拆解原课件代表性例题（标注页码）并补充 1 个条件微调后的变式分析，把容易丢分的隐蔽前提直接点透。结尾给 1 道紧扣本节核心的思考/小测题（先不给答案），并简短问我是否存为本地笔记${scope === 'module' ? '或继续下一模块' : ''}。`
    );
  }
  if (mode === 'socratic') {
    return (
      sharedStyleRules +
      `\n【本次讲述视角：苏格拉底对话】\n` +
      `请用自然流畅的互动对话带我一步步自己把这一${scope === 'module' ? '模块' : '页'}的核心结论推出来，不要一次性剧透全部答案：先简明交代当前所处页码和要解决的核心问题，讲透第一个直觉与已知条件，然后顺势抛出 1 个恰到好处的引导问题等我回答；若我卡壳，请先给具象提示或平行类比例题作扶梯，等共同走完推导与原课件例题后，再问我是否保存笔记${scope === 'module' ? '或继续下一模块' : ''}。`
    );
  }
  return (
    sharedStyleRules +
    `\n【本次讲述视角：直觉沉浸】\n` +
    `请像一位把概念吃得极透的大学名师一样，把这一${scope === 'module' ? '模块' : '页'}自然贯通地讲透：从问题本身出发建立清晰的几何/物理直觉，顺畅衔接上一部分知识，一步不跳地展开定义、符号含义、前提边界与严密推导，再结合原课件 1–2 道代表性例题（标注页码）把审题思路与完整演算走通，并在关键处顺带点透最容易混淆的本质误区。讲完后用 1 个直击本质的思考题收尾（先不剧透答案），并简短问我是否保存本地笔记${scope === 'module' ? '或继续下一模块' : ''}。`
  );
}

const TABS: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
  { key: 'slides', label: '课件', icon: <Layers size={14} /> },
  { key: 'mistakes', label: '错题与笔记', icon: <FileText size={14} /> },
  { key: 'review', label: '今日复习', icon: <Flame size={14} /> },
  { key: 'overview', label: '总览', icon: <Target size={14} /> },
];

const SUBJECT_COLORS = [
  'linear-gradient(135deg, #5b4ce2 0%, #8e6bf5 100%)',
  'linear-gradient(135deg, #6b58e8 0%, #a27dfa 100%)',
  'linear-gradient(135deg, #7b66ee 0%, #b388ff 100%)',
  'linear-gradient(135deg, #6258d8 0%, #9582f2 100%)',
  'linear-gradient(135deg, #7464e4 0%, #ab90fa 100%)',
  'linear-gradient(135deg, #8670ec 0%, #c19dff 100%)',
  'linear-gradient(135deg, #6d61dc 0%, #a792f6 100%)',
];
const REASON_TAGS = ['概念不清', '公式记混', '计算粗心', '思路卡壳', '高频考点'];

const LATEX_SNIPPETS: Array<{ label: string; code: string }> = [
  { label: '分数', code: '$\\frac{a}{b}$' },
  { label: '积分', code: '$\\int_{a}^{b} f(x)\\,dx$' },
  { label: '极限', code: '$\\lim_{x \\to 0}$' },
  { label: '求和', code: '$\\sum_{n=1}^{\\infty}$' },
  { label: '偏导', code: '$\\frac{\\partial f}{\\partial x}$' },
  { label: '向量', code: '$\\vec{F}$' },
  { label: '矩阵', code: '$$\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}$$' },
  { label: '根号', code: '$\\sqrt{x}$' },
  { label: '推出', code: '$\\Rightarrow$' },
  { label: '无穷', code: '$\\infty$' },
];

const STATUS_LABEL: Record<string, string> = {
  todo: '未学',
  learning: '学习中',
  mastered: '已掌握',
};

const NEXT_STATUS: Record<string, 'todo' | 'learning' | 'mastered'> = {
  todo: 'learning',
  learning: 'mastered',
  mastered: 'todo',
};

interface FolderTreeNode {
  id: string;
  name: string;
  folders: FolderTreeNode[];
  files: CourseFile[];
  filePaths: string[];
  totalCount: number;
  masteredCount: number;
}

function splitGroupSegments(group: string): string[] {
  if (!group || group === '根目录') return [];
  return group
    .split(/[/\\]+/)
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && s !== '根目录');
}

function buildFolderTree(
  courseName: string,
  files: CourseFile[],
  query: string,
): { rootFiles: CourseFile[]; folders: FolderTreeNode[] } {
  const rootFiles: CourseFile[] = [];
  const rootMap = new Map<string, FolderTreeNode>();
  const childMaps = new WeakMap<FolderTreeNode, Map<string, FolderTreeNode>>();

  for (const file of files) {
    const visible = !query || file.name.toLowerCase().includes(query) || file.group.toLowerCase().includes(query);
    const segs = splitGroupSegments(file.group);
    if (segs.length === 0) {
      if (visible) rootFiles.push(file);
      continue;
    }
    let currentMap = rootMap;
    let currentList: FolderTreeNode[] | null = null;
    let prefix = '';
    let node: FolderTreeNode | null = null;

    for (const seg of segs) {
      prefix = prefix ? `${prefix}/${seg}` : seg;
      let existing = currentMap.get(seg);
      if (!existing) {
        existing = {
          id: `${courseName}::${prefix}`,
          name: seg,
          folders: [],
          files: [],
          filePaths: [],
          totalCount: 0,
          masteredCount: 0,
        };
        currentMap.set(seg, existing);
        childMaps.set(existing, new Map());
        if (currentList) currentList.push(existing);
      }
      existing.filePaths.push(file.rel_path);
      node = existing;
      currentMap = childMaps.get(existing)!;
      currentList = existing.folders;
    }

    if (node && visible) {
      node.files.push(file);
    }
  }

  const finalize = (n: FolderTreeNode): boolean => {
    let total = n.files.length;
    let mastered = n.files.filter((f) => f.status === 'mastered').length;
    n.folders = n.folders.filter((child) => {
      if (!finalize(child)) return false;
      total += child.totalCount;
      mastered += child.masteredCount;
      return true;
    });
    n.totalCount = total;
    n.masteredCount = mastered;
    return total > 0;
  };

  const folders = Array.from(rootMap.values()).filter(finalize);
  return { rootFiles, folders };
}

function getSubjectColor(idx: number): string {
  return SUBJECT_COLORS[idx % SUBJECT_COLORS.length];
}

function parseToolResult<T>(res: unknown): T | null {
  if (!res || typeof res !== 'object') return null;
  const r = res as Record<string, unknown>;
  if (r.structuredContent && typeof r.structuredContent === 'object') {
    return r.structuredContent as T;
  }
  const content = r.content as Array<{ type?: string; text?: string }> | undefined;
  if (Array.isArray(content)) {
    for (const block of content) {
      if (block?.type === 'text' && block.text) {
        try {
          return JSON.parse(block.text) as T;
        } catch {
          // ignore
        }
      }
    }
  }
  return null;
}

export default function AppView() {
  const mcpRef = useRef<McpApp | null>(null);
  const [connected, setConnected] = useState(false);
  const [canMessage, setCanMessage] = useState(false);
  const [dshVisuals, setDshVisuals] = useState(false);
  const [visual, setVisual] = useState<StudyVisualData | null>(null);
  const [visualOpen, setVisualOpen] = useState(false);
  const visualId = useRef('');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [toast, setToast] = useState<string>('');

  // Tabs & Sliding Segmented Indicator
  const [tab, setTab] = useState<TabKey>('slides');
  const segWrapRef = useRef<HTMLElement | null>(null);
  const segBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number }>({ left: 3, width: 64 });

  // App state
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [standaloneWeb, setStandaloneWeb] = useState(false);

  // Dynamic folder picker, teaching mode & cross-client sync state
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderInput, setFolderInput] = useState('');
  const [folderBusy, setFolderBusy] = useState(false);
  const [refreshingCatalog, setRefreshingCatalog] = useState(false);
  const [teachingMode, setTeachingMode] = useState<TeachingModeKey>('intuition');
  const [relayPrompt, setRelayPrompt] = useState<{ title: string; prompt: string; shortCmd: string } | null>(null);
  const lastSyncSeqRef = useRef<number>(0);

  // Slide browser state
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [search, setSearch] = useState('');
  const [batchRoot, setBatchRoot] = useState<string | null>(null);
  const [batchDialogOpen, setBatchDialogOpen] = useState(false);
  const catalogRoot = data?.catalog.root ?? '';
  const batchActive = batchRoot !== null && batchRoot === catalogRoot;
  const endBatchSelection = useCallback(() => {
    setBatchRoot(null);
    setBatchDialogOpen(false);
  }, []);
  useEffect(() => {
    if (batchRoot !== null && batchRoot !== catalogRoot) endBatchSelection();
  }, [batchRoot, catalogRoot, endBatchSelection]);
  const [expandedCourses, setExpandedCourses] = useState<Record<string, boolean>>({});
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [activeFile, setActiveFile] = useState<CourseFile | null>(null);
  const activeFileRef = useRef<CourseFile | null>(null);
  const [renderedPage, setRenderedPage] = useState<RenderedPage | null>(null);
  const [pageLoading, setPageLoading] = useState(false);
  const [pageInput, setPageInput] = useState('1');

  // User-triggered AI Modular Mode state
  const [slideMode, setSlideMode] = useState<SlideViewMode>('reader');
  const [savedModules, setSavedModules] = useState<StudyModule[]>([]);
  const [doneModuleIndices, setDoneModuleIndices] = useState<number[]>([]);
  const [aiSplitting, setAiSplitting] = useState(false);
  const [teachingNotice, setTeachingNotice] = useState('');
  const preSplitSnapshotRef = useRef<string>('');

  // Drag-to-crop state on slide image
  const [cropMode, setCropMode] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [cropBox, setCropBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  // Mistakes & Notes state
  const [subTab, setSubTab] = useState<'mistakes' | 'notes'>('mistakes');
  const [filterCourse, setFilterCourse] = useState('全部');
  const [filterTag, setFilterTag] = useState('全部');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  // Mistake modal
  const [mistakeModalOpen, setMistakeModalOpen] = useState(false);
  const [mCourse, setMCourse] = useState('');
  const [mTitle, setMTitle] = useState('');
  const [mQuestion, setMQuestion] = useState('');
  const [mAnswer, setMAnswer] = useState('');
  const [mTag, setMTag] = useState(REASON_TAGS[0]);
  const [mSourceFile, setMSourceFile] = useState('');
  const [mSourcePage, setMSourcePage] = useState(0);
  const [mImage, setMImage] = useState('');
  const [mEditingId, setMEditingId] = useState('');
  const [activeField, setActiveField] = useState<'q' | 'a'>('q');

  // Note modal
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [nCourse, setNCourse] = useState('');
  const [nTitle, setNTitle] = useState('');
  const [nContent, setNContent] = useState('');
  const [nEditingId, setNEditingId] = useState('');

  // Review state
  const [reviewShowAnswer, setReviewShowAnswer] = useState(false);

  // Exam form
  const [examCourse, setExamCourse] = useState('');
  const [examTitle, setExamTitle] = useState('');
  const [examDate, setExamDate] = useState('');

  // Pomodoro timer (25 min default)
  const POMO_TOTAL = 25 * 60;
  const [pomoSec, setPomoSec] = useState(POMO_TOTAL);
  const [pomoRunning, setPomoRunning] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? '' : prev));
    }, 3200);
  }, []);

  const flashTeachingNotice = useCallback((msg: string) => {
    setTeachingNotice(msg);
    window.setTimeout(() => {
      setTeachingNotice((prev) => (prev === msg ? '' : prev));
    }, 7500);
  }, []);

  const callTool = useCallback(async <T,>(name: string, args: Record<string, unknown> = {}): Promise<T | null> => {
    const app = mcpRef.current;
    if (app) {
      const res = await app.callServerTool({ name, arguments: args });
      return parseToolResult<T>(res);
    }
    // Standalone HTTP Web Studio bridge fallback (Codex CLI / DeepSeek Harness / Claude Code / Cursor)
    if (window.location.protocol === 'file:') {
      throw new Error('请勿直接双击打开静态 HTML，请先运行 python install.py --client web 启动本地服务后访问 http://127.0.0.1:8765');
    }
    if (window.location.protocol.startsWith('http')) {
      let resp: Response;
      try {
        resp = await fetch('/api/tool', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, arguments: args }),
        });
      } catch {
        throw new Error('本地工作台后台服务未运行或已断开，请重新运行 python install.py --client web 启动服务后再刷新本页');
      }
      const json = (await resp.json()) as { result?: T; error?: string };
      if (!resp.ok || json.error) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      return (json.result ?? null) as T | null;
    }
    return null;
  }, []);

  const batch = useBatchDraft(catalogRoot, connected, callTool);
  const batchPaths = useMemo(() => new Set(batch.draft?.paths ?? []), [batch.draft?.paths]);
  const batchFiles = useMemo(
    () => (data?.catalog.courses ?? []).flatMap((course) => course.files.filter((file) => batchPaths.has(file.rel_path))),
    [batchPaths, data?.catalog.courses],
  );
  const missingBatchFiles = useMemo(() => {
    const found = new Set(batchFiles.map((file) => file.rel_path));
    return [...batchPaths].filter((path) => !found.has(path));
  }, [batchFiles, batchPaths]);
  const batchDraft = batch.draft ?? { paths: [], request: '', mode: teachingMode };

  const fetchSavedModules = useCallback(
    async (relPath: string): Promise<SavedModulesResponse | null> => {
      try {
        const res = await callTool<SavedModulesResponse>('app_get_saved_modules', { rel_path: relPath });
        if (res && activeFileRef.current?.rel_path === relPath) {
          setSavedModules(res.modules || []);
          setDoneModuleIndices(res.done_indices || []);
        }
        return res;
      } catch {
        return null;
      }
    },
    [callTool],
  );

  const expandAncestorsForFile = useCallback((file: CourseFile) => {
    const courseName = file.rel_path.split('/')[0];
    if (courseName) {
      setExpandedCourses((prev) => (prev[courseName] ? prev : { ...prev, [courseName]: true }));
      const segs = splitGroupSegments(file.group);
      if (segs.length > 0) {
        setExpandedFolders((prev) => {
          const next = { ...prev };
          let changed = false;
          let prefix = '';
          for (const seg of segs) {
            prefix = prefix ? `${prefix}/${seg}` : seg;
            const key = `${courseName}::${prefix}`;
            if (!next[key]) {
              next[key] = true;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }
    }
  }, []);

  // Stable loadPage (uses activeFileRef — NEVER causes connect() effect churn!)
  const loadPage = useCallback(
    async (file: CourseFile, pageNum: number, forceViewMode?: SlideViewMode) => {
      const fileChanged = activeFileRef.current?.rel_path !== file.rel_path;
      activeFileRef.current = file;
      setActiveFile(file);
      expandAncestorsForFile(file);
      setPageLoading(true);
      setCropMode(false);
      setCropBox(null);

      if (fileChanged) {
        setAiSplitting(false);
        setSavedModules([]);
        setDoneModuleIndices([]);
        setSlideMode(forceViewMode || 'reader');
      } else if (forceViewMode) {
        setSlideMode(forceViewMode);
      }

      try {
        const res = await callTool<RenderedPage>('app_render_page', {
          rel_path: file.rel_path,
          page: Math.max(1, pageNum),
        });
        if (res && activeFileRef.current?.rel_path === file.rel_path) {
          setRenderedPage(res);
          setPageInput(String(res.page));
          setData((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              catalog: {
                ...prev.catalog,
                courses: prev.catalog.courses.map((c) => ({
                  ...c,
                  files: c.files.map((f) =>
                    f.rel_path === file.rel_path
                      ? {
                          ...f,
                          last_page: res.page,
                          total_pages: res.total_pages,
                          status: f.status === 'todo' ? 'learning' : f.status,
                        }
                      : f,
                  ),
                })),
              },
            };
          });
        }
        if (fileChanged || forceViewMode === 'modular') {
          const mods = await fetchSavedModules(file.rel_path);
          if (forceViewMode === 'modular' && mods?.has_modules) {
            setAiSplitting(false);
            setSlideMode('modular');
          }
        }
      } catch (err) {
        showToast(`加载页面失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setPageLoading(false);
      }
    },
    [callTool, expandAncestorsForFile, fetchSavedModules, showToast],
  );

  const refreshBootstrap = useCallback(
    async (jumpFile?: string, jumpPage?: number, jumpTab?: string, jumpMode?: string) => {
      setLoading(true);
      try {
        const payload = await callTool<BootstrapPayload>('app_bootstrap', {});
        if (payload) {
          setData(payload);
          if (typeof payload.sync_seq === 'number' && payload.sync_seq > lastSyncSeqRef.current) {
            lastSyncSeqRef.current = payload.sync_seq;
          }
          if (payload.teaching_mode) {
            setTeachingMode(payload.teaching_mode);
          }
          if (payload.courseware_root) {
            setFolderInput(payload.courseware_root);
          }
          const courses = payload.catalog.courses;
          if (courses.length > 0) {
            setExpandedCourses((prev) =>
              Object.keys(prev).length > 0 ? prev : { [courses[0].name]: true },
            );
            setMCourse((prev) => prev || courses[0].display_name);
            setNCourse((prev) => prev || courses[0].display_name);
            setExamCourse((prev) => prev || courses[0].display_name);
          }
          if (jumpTab && ['slides', 'mistakes', 'review', 'overview'].includes(jumpTab)) {
            setTab(jumpTab as TabKey);
          }
          const targetRel = jumpFile || payload.initial_view?.file;
          if (targetRel) {
            for (const c of courses) {
              const found = c.files.find(
                (f) => f.rel_path === targetRel || f.abs_path === targetRel || f.name === targetRel,
              );
              if (found) {
                setExpandedCourses((prev) => ({ ...prev, [c.name]: true }));
                const desiredMode =
                  jumpMode === 'modular' || jumpMode === 'reader' ? (jumpMode as SlideViewMode) : undefined;
                await loadPage(found, jumpPage || found.last_page || 1, desiredMode);
                break;
              }
            }
          }
        }
      } finally {
        setLoading(false);
      }
    },
    [callTool, loadPage],
  );

  // Keep latest refreshBootstrap in ref so McpApp.connect() runs STRICTLY ONCE on mount!
  const refreshRef = useRef(refreshBootstrap);
  refreshRef.current = refreshBootstrap;
  const toastRef = useRef(showToast);
  toastRef.current = showToast;

  // STRICT SINGLE-MOUNT CONNECTION (MCP App iframe OR Standalone Localhost Web Bridge)
  useEffect(() => {
    let alive = true;
    const isStandaloneHttp = window.parent === window && window.location.protocol.startsWith('http');

    if (isStandaloneHttp) {
      setStandaloneWeb(true);
      setConnected(true);
      setCanMessage(false);
      void refreshRef.current();
      return () => {
        alive = false;
      };
    }

    const app = new McpApp({ name: '阿B的学习之旅', version: '2.2.0' }, { availableDisplayModes: ['inline', 'fullscreen'] });
    mcpRef.current = app;

    app.ontoolresult = (result) => {
      if (!alive) return;
      const parsed = parseToolResult<{
        initial_view?: { tab?: string; file?: string; page?: number; view_mode?: string };
      }>(result);
      const iv = parsed?.initial_view;
      void refreshRef.current(iv?.file, iv?.page, iv?.tab, iv?.view_mode);
    };

    app.onhostcontextchanged = (ctx) => {
      if (!alive) return;
      if (ctx.theme === 'dark' || ctx.theme === 'light') {
        setTheme(ctx.theme);
        applyDocumentTheme(ctx.theme);
      }
      if (ctx.styles?.variables) {
        applyHostStyleVariables(ctx.styles.variables);
      }
    };

    app
      .connect()
      .then(() => {
        if (!alive) return;
        setConnected(true);
        const ctx = app.getHostContext();
        if (ctx?.theme === 'dark' || ctx?.theme === 'light') {
          setTheme(ctx.theme);
          applyDocumentTheme(ctx.theme);
        }
        if (ctx?.styles?.variables) {
          applyHostStyleVariables(ctx.styles.variables);
        }
        const caps = app.getHostCapabilities();
        setCanMessage(Boolean(caps?.message));
        setDshVisuals(Boolean(caps?.experimental?.['studyjourney/dsh']));
        void refreshRef.current();
      })
      .catch((err) => {
        if (!alive) return;
        setLoading(false);
        toastRef.current(`连接宿主失败：${err instanceof Error ? err.message : String(err)}`);
      });

    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!dshVisuals) return;
    let active = true;
    let pending = false;
    async function checkVisual() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const result = await callTool<{ visual: StudyVisualData | null }>('app_get_study_visual', {
          after_id: visualId.current,
        });
        if (active && result?.visual) {
          const reopen = visualId.current !== '';
          visualId.current = result.visual.id;
          setVisual(result.visual);
          if (reopen) showToast('新示意图已生成，点击顶部「示意图」查看');
          else showToast('点击顶部「示意图」查看配图');
        }
      } catch {
        // The toolbar shows the last successful visual across transient reconnects.
      } finally {
        pending = false;
      }
    }
    void checkVisual();
    const timer = window.setInterval(() => void checkVisual(), 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, [dshVisuals, callTool, showToast]);

  // Bidirectional Live Sync Poller (Left DSH/Codex/Claude AI -> Right Workbench auto-sync!)
  useEffect(() => {
    if (!connected) return;
    let busy = false;
    const timer = window.setInterval(async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const res = await callTool<SyncPollResponse>('app_poll_sync', {
          since_seq: lastSyncSeqRef.current,
        });
        if (!res) return;
        if (res.seq > lastSyncSeqRef.current) {
          lastSyncSeqRef.current = res.seq;
        }
        if (res.changed && res.event) {
          const ev = res.event;
          setRelayPrompt(null);
          if (ev.action === 'modules_saved' || ev.action === 'navigate') {
            setAiSplitting(false);
            if (ev.view_mode === 'modular') {
              setSidebarOpen(false);
            }
            await refreshRef.current(
              ev.file_path || activeFileRef.current?.rel_path,
              ev.page || undefined,
              ev.tab || 'slides',
              ev.view_mode || undefined,
            );
            if (ev.message) toastRef.current(ev.message);
          } else if (ev.action === 'catalog_changed' || ev.action === 'refresh') {
            await refreshRef.current(
              activeFileRef.current?.rel_path,
              undefined,
              undefined,
              undefined,
            );
            if (ev.message) toastRef.current(ev.message);
          }
        }
      } catch {
        // ignore transient network errors while polling
      } finally {
        busy = false;
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [connected, callTool]);

  // Poll SQLite while AI is actively analyzing modules so UI switches automatically once AI calls save_courseware_modules
  useEffect(() => {
    if (!aiSplitting || !activeFile) return;
    const rel = activeFile.rel_path;
    let ticks = 0;
    const timer = window.setInterval(async () => {
      ticks += 1;
      if (ticks > 40) {
        setAiSplitting(false);
        showToast('等待 AI 拆模块超时，可点「刷新查看」重试');
        return;
      }
      const res = await fetchSavedModules(rel);
      if (res?.has_modules) {
        const sig = JSON.stringify(res.modules);
        if (sig !== preSplitSnapshotRef.current) {
          setAiSplitting(false);
          setSlideMode('modular');
          setSidebarOpen(false);
          showToast(`AI 已按知识点拆出 ${res.modules.length} 个学习模块，已切换至模块精讲模式`);
        }
      }
    }, 2400);
    return () => window.clearInterval(timer);
  }, [aiSplitting, activeFile, fetchSavedModules, showToast]);

  const dueMistakes = useMemo(() => {
    if (!data) return [];
    const today = new Date().toISOString().slice(0, 10);
    return data.mistakes.filter((m) => m.next_review_date <= today);
  }, [data]);

  const updateIndicator = useCallback(() => {
    const btn = segBtnRefs.current[tab];
    const wrap = segWrapRef.current;
    if (!btn || !wrap) return;
    const wRect = wrap.getBoundingClientRect();
    const bRect = btn.getBoundingClientRect();
    setIndicator({ left: bRect.left - wRect.left, width: bRect.width });
  }, [tab]);

  useLayoutEffect(() => {
    updateIndicator();
    window.addEventListener('resize', updateIndicator);
    return () => window.removeEventListener('resize', updateIndicator);
  }, [updateIndicator, dueMistakes.length]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Keyboard arrow navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (tab !== 'slides' || !activeFile || !renderedPage || pageLoading || aiSplitting) return;
      if (mistakeModalOpen || noteModalOpen || visualOpen || (batchActive && batchDialogOpen)) return;
      const elTag = (e.target as HTMLElement | null)?.tagName;
      if (elTag === 'INPUT' || elTag === 'TEXTAREA' || elTag === 'SELECT') return;
      if (e.key === 'ArrowLeft' && renderedPage.page > 1) {
        e.preventDefault();
        void loadPage(activeFile, renderedPage.page - 1);
      } else if (e.key === 'ArrowRight' && renderedPage.page < renderedPage.total_pages) {
        e.preventDefault();
        void loadPage(activeFile, renderedPage.page + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, activeFile, renderedPage, pageLoading, aiSplitting, mistakeModalOpen, noteModalOpen, visualOpen, batchActive, batchDialogOpen, loadPage]);

  // Pomodoro tick
  useEffect(() => {
    if (!pomoRunning) return;
    const timer = window.setInterval(() => {
      setPomoSec((s) => {
        if (s <= 1) {
          setPomoRunning(false);
          const courseLabel = activeFile ? activeFile.rel_path.split('/')[0] : '自由专注';
          void callTool<PomodoroStats>('app_log_pomodoro', { course: courseLabel, minutes: 25 }).then((stats) => {
            if (stats) {
              setData((prev) => (prev ? { ...prev, pomodoro: stats } : prev));
            }
            showToast('完成一个 25 分钟番茄钟，专注时长已落盘');
          });
          return POMO_TOTAL;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [pomoRunning, activeFile, callTool, showToast]);

  const sendToAgent = useCallback(
    async (
      text: string,
      liveHint?: string,
      shortCmd = '讲当前页',
      reportFailure?: (message: string, manualPrompt?: string) => void,
    ): Promise<boolean> => {
      const app = mcpRef.current;
      const report = reportFailure ?? showToast;
      if (app && canMessage) {
        try {
          const extended = app.getHostCapabilities()?.experimental?.['openai/message'];
          const result = await app.sendMessage({
            role: 'user',
            content: [{ type: 'text', text }],
            ...(extended && { _meta: { 'openai/message': { target: 'active', send: true } } }),
          });
          if (result.isError) {
            report('当前聊天未接受这条指令，请稍后重试');
            return false;
          }
          if (liveHint) flashTeachingNotice(liveHint);
          else showToast('已发送到当前聊天');
          return true;
        } catch (error) {
          report(`请检查当前聊天是否收到指令：${error instanceof Error ? error.message : String(error)}`);
          return false;
        }
      }
      let copied = false;
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = false;
      }
      if (reportFailure) {
        reportFailure(
          copied ? '指令已复制。请粘贴到 Codex 聊天并发送。' : '请手动复制下面的完整指令，粘贴到 Codex 聊天并发送。',
          copied ? undefined : text,
        );
        return false;
      }
      setRelayPrompt({
        title: copied ? '指令已复制 · 粘贴到左侧 DSH / Codex 即可联动' : '请复制指令发给左侧 DSH / Codex',
        prompt: text,
        shortCmd,
      });
      return false;
    },
    [canMessage, flashTeachingNotice, showToast],
  );

  const handleSendBatch = async (
    request: string,
    mode: TeachingModeKey,
    reportFailure: (message: string, manualPrompt?: string) => void,
  ) => {
    if (batchFiles.length === 0) return;
    const revision = await batch.flush();
    if (revision === null) {
      reportFailure('草稿尚未保存，请处理保存提示后再发送。');
      return;
    }
    const style = TEACHING_MODES.find((item) => item.key === mode)!;
    const files = batchFiles.map((file) => `- ${JSON.stringify(file.rel_path)}`).join('\n');
    const prompt =
      `【阿B的学习之旅 · 批量课件研习】\n` +
      `课件库：${catalogRoot}\n` +
      `选中的课件（${batchFiles.length} 份，路径相对于课件库）：\n${files}\n\n` +
      `讲解模式：${style.label}。如果任务涉及复习或讲解，请按这个方式进行：${style.tip}。\n` +
      `请以以上文件清单为范围。先根据操作要求读取所需内容，可用 get_document_outline 获取提纲，再按需读取相关页；引用时标明文件与页码。如果当前课件库已切换，或有文件无法读取，请指出具体文件。\n\n` +
      `我的操作要求：\n${request}`;
    if (await sendToAgent(prompt, undefined, undefined, reportFailure)) {
      batch.clear(revision);
      endBatchSelection();
    }
  };

  // Dynamic folder picker, switching & live catalog refresh
  const applyNewCatalogPayload = useCallback(
    (payload: BootstrapPayload, toastMsg: string, resetSelection: boolean) => {
      setData(payload);
      if (payload.courseware_root) setFolderInput(payload.courseware_root);
      if (payload.teaching_mode) setTeachingMode(payload.teaching_mode);
      const courses = payload.catalog.courses;
      if (resetSelection) {
        activeFileRef.current = null;
        setActiveFile(null);
        setRenderedPage(null);
        setSavedModules([]);
        setDoneModuleIndices([]);
        setSlideMode('reader');
        setSidebarOpen(true);
        setExpandedFolders({});
        setExpandedCourses(courses.length > 0 ? { [courses[0].name]: true } : {});
      }
      showToast(toastMsg);
    },
    [showToast],
  );

  const handleRefreshCatalog = async () => {
    if (refreshingCatalog) return;
    setRefreshingCatalog(true);
    try {
      const payload = await callTool<BootstrapPayload>('app_refresh_catalog', {});
      if (payload) {
        applyNewCatalogPayload(
          payload,
          `目录已刷新：${payload.catalog.courses.length} 门课 · ${payload.catalog.total_files} 份课件`,
          false,
        );
      }
    } catch (err) {
      showToast(`刷新失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setRefreshingCatalog(false);
    }
  };

  const handleNativePickFolder = async () => {
    if (folderBusy) return;
    setFolderBusy(true);
    try {
      const res = await callTool<BootstrapPayload & { cancelled?: boolean }>('app_pick_courseware_dir', {});
      if (res && !res.cancelled && res.catalog) {
        setFolderModalOpen(false);
        applyNewCatalogPayload(
          res,
          `已切换目录：${res.catalog.courses.length} 门课 · ${res.catalog.total_files} 份课件`,
          true,
        );
      }
    } catch (err) {
      showToast(`选择文件夹失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setFolderBusy(false);
    }
  };

  const handleApplyFolderPath = async (targetPath: string) => {
    const trimmed = targetPath.trim();
    if (!trimmed || folderBusy) return;
    setFolderBusy(true);
    try {
      const payload = await callTool<BootstrapPayload>('app_set_courseware_dir', { folder_path: trimmed });
      if (payload) {
        setFolderModalOpen(false);
        applyNewCatalogPayload(
          payload,
          `已切换至新目录：${payload.catalog.courses.length} 门课 · ${payload.catalog.total_files} 份课件`,
          true,
        );
      }
    } catch (err) {
      showToast(`切换失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setFolderBusy(false);
    }
  };

  const handleChangeTeachingMode = async (mode: TeachingModeKey) => {
    setTeachingMode(mode);
    const meta = TEACHING_MODES.find((m) => m.key === mode);
    if (meta) showToast(`已切换讲解模式：${meta.label}`);
    try {
      await callTool('app_set_teaching_mode', { mode });
    } catch {
      // keep local state
    }
  };

  const activeModule: StudyModule | null = useMemo(() => {
    if (!savedModules.length) return null;
    const curPage = renderedPage?.page || 1;
    return savedModules.find((m) => curPage >= m.start_page && curPage <= m.end_page) || savedModules[0];
  }, [savedModules, renderedPage]);

  // Continuously sync current active file/page/module/tab to SQLite so DSH/Codex can read it via get_active_study_context()
  useEffect(() => {
    if (!connected || !activeFile) return;
    void callTool('app_set_active_context', {
      rel_path: activeFile?.rel_path || '',
      page: renderedPage?.page || activeFile?.last_page || 1,
      total_pages: renderedPage?.total_pages || activeFile?.total_pages || 0,
      view_mode: slideMode,
      active_module_idx: activeModule?.index || 0,
      tab,
    }).catch(() => {});
  }, [connected, activeFile?.rel_path, renderedPage?.page, renderedPage?.total_pages, slideMode, activeModule?.index, tab, callTool]);

  // Trigger AI-powered progressive module splitting (ONLY on user click!)
  const handleTriggerAiSplit = async () => {
    if (!activeFile) return;
    preSplitSnapshotRef.current = JSON.stringify(savedModules);
    const courseName = activeFile.rel_path.split('/')[0].replace(/^\d+_/, '');
    const prompt =
      `【阿B的学习之旅 · AI 智能拆模块】\n` +
      `课程：${courseName}\n` +
      `课件：${activeFile.rel_path}（共 ${renderedPage?.total_pages || activeFile.total_pages || '未知'} 页）\n\n` +
      `请先调用 get_document_outline(file_path="${activeFile.rel_path}") 深度通读整份课件，然后按「知识点由浅入深、循序渐进」的教学逻辑把本节拆分成 3–6 个清晰的学习模块（页码连续覆盖全篇，每个模块包含 title、start_page、end_page、goal、key_points）。\n` +
      `拆完后请立即依次调用：\n` +
      `1. save_courseware_modules(file_path="${activeFile.rel_path}", modules=[...])\n` +
      `2. open_study_journey(file_path="${activeFile.rel_path}", page=1, view_mode="modular")\n` +
      `这样我的右侧工作台会自动切换到全套模块化精讲界面！`;
    if (canMessage) {
      setAiSplitting(true);
    }
    const sent = await sendToAgent(
      prompt,
      '等待左侧 AI 拆模块，拆完后右侧将自动切入全套模块路线图',
      '拆模块',
    );
    if (!sent) {
      setAiSplitting(false);
    }
  };

  // Module-level deep vivid micro-lesson (adapts to selected 4-mode pedagogy!)
  const handleTeachModule = (mod: StudyModule) => {
    if (!activeFile) return;
    const courseName = activeFile.rel_path.split('/')[0].replace(/^\d+_/, '');
    const modeLabel = TEACHING_MODES.find((m) => m.key === teachingMode)?.label || '直觉沉浸';
    const allModulesOverview = savedModules
      .map((m) => `M${m.index}「${m.title}」(P${m.start_page}-P${m.end_page})`)
      .join(' → ');
    const contextHint = dshVisuals
      ? '获取模块提取的全文；支持看图时再核对公式和例题页图。文字不足以核实图片内容时，请标出对应页码。'
      : '读全本模块文字并用 read_file 查看所有关键公式/例题高清图。';
    const prompt =
      `【阿B的学习之旅 · 按模块精讲 · ${modeLabel}】\n` +
      `课程：${courseName}\n` +
      `课件：${activeFile.rel_path}\n` +
      `当前模块：模块 ${mod.index}「${mod.title}」（第 ${mod.start_page}–${mod.end_page} 页，共 ${mod.page_count} 页）\n` +
      (mod.goal ? `学习目标：${mod.goal}\n` : '') +
      (allModulesOverview ? `循序渐进路线：${allModulesOverview}\n` : '') +
      `\n请先调用 get_module_context(file_path="${activeFile.rel_path}", start_page=${mod.start_page}, end_page=${mod.end_page}) ${contextHint} 然后按以下风格深度讲解：\n\n` +
      buildModePromptBlock(teachingMode, 'module');
    void sendToAgent(
      prompt,
      `正在以「${modeLabel}」模式读取「模块 ${mod.index} · ${mod.title}」并组织精讲`,
      '讲本模块',
    );
  };

  // Single-page deep teaching (always preserved, adapts to selected 4-mode pedagogy!)
  const handleTeachCurrentPage = () => {
    if (!activeFile || !renderedPage) return;
    const courseName = activeFile.rel_path.split('/')[0].replace(/^\d+_/, '');
    const modeLabel = TEACHING_MODES.find((m) => m.key === teachingMode)?.label || '直觉沉浸';
    const imgHint = dshVisuals
      ? '\n请先通过 get_slide_context 读取本页。右侧已显示原课件；文字无法确认的图示或公式请标明证据不足。'
      : renderedPage.image_path
      ? `\n高清渲染页图路径：${renderedPage.image_path}（请先用 read_file 查看该图以确保公式与插图无遗漏）`
      : '';
    const snippet = renderedPage.text ? `\n\n本页提取文字：\n${renderedPage.text.slice(0, 1800)}` : '';
    const prompt =
      `【阿B的学习之旅 · 讲当前页 · ${modeLabel}】\n` +
      `课程：${courseName}\n` +
      `课件：${activeFile.rel_path}（第 ${renderedPage.page} / ${renderedPage.total_pages} 页）${imgHint}${snippet}\n\n` +
      buildModePromptBlock(teachingMode, 'page');
    void sendToAgent(prompt, `正在以「${modeLabel}」模式精讲第 ${renderedPage.page} 页`, '讲当前页');
  };

  const handleQuiz = (mod?: StudyModule | null) => {
    if (!activeFile || !renderedPage) return;
    const courseName = activeFile.rel_path.split('/')[0].replace(/^\d+_/, '');
    if (mod) {
      const prompt =
        `【阿B的学习之旅 · 模块自测 3 题】\n` +
        `课程：${courseName}\n` +
        `课件：${activeFile.rel_path} · 模块 ${mod.index}「${mod.title}」（P${mod.start_page}–P${mod.end_page}）\n\n` +
        `请围绕本模块知识点由浅入深出 3 道自测题（先不要给答案！），等我作答后逐题批改，做错的直接用 add_mistake_card 收入错题本。`;
      void sendToAgent(prompt, `正在为模块 ${mod.index} 生成 3 道由浅入深自测题…`, '出3题');
      return;
    }
    const imgHint = dshVisuals
      ? '\n先用 get_slide_context 读取本页，按能从课件核实的知识点出题。'
      : renderedPage.image_path
      ? `\n高清渲染页图路径：${renderedPage.image_path}（请先 read_file 看图）`
      : '';
    const prompt =
      `【阿B的学习之旅 · 按本页出 3 道自测题】\n` +
      `课程：${courseName}\n` +
      `课件：${activeFile.rel_path}（第 ${renderedPage.page} 页）${imgHint}\n\n` +
      `请围绕本页知识点由浅入深出 3 道自测题（先不要给答案！），等我作答后逐题批改讲解，把我做错或模糊的题直接用 add_mistake_card 收入错题本。`;
    void sendToAgent(prompt, `正在为第 ${renderedPage.page} 页生成 3 道自测题…`, '出3题');
  };

  const handleToggleModuleDone = async (e: React.MouseEvent, modIdx: number) => {
    e.stopPropagation();
    if (!activeFile) return;
    const isDone = doneModuleIndices.includes(modIdx);
    const res = await callTool<{ done_indices: number[] }>('app_toggle_module_done', {
      rel_path: activeFile.rel_path,
      module_idx: modIdx,
      done: !isDone,
    });
    if (res) setDoneModuleIndices(res.done_indices);
  };

  const handleNextModule = async () => {
    if (!activeFile || !activeModule || !savedModules.length) return;
    // Mark current module done
    if (!doneModuleIndices.includes(activeModule.index)) {
      const res = await callTool<{ done_indices: number[] }>('app_toggle_module_done', {
        rel_path: activeFile.rel_path,
        module_idx: activeModule.index,
        done: true,
      });
      if (res) setDoneModuleIndices(res.done_indices);
    }
    const nextMod = savedModules.find((m) => m.index === activeModule.index + 1);
    if (nextMod) {
      await loadPage(activeFile, nextMod.start_page, 'modular');
      showToast(`已进入模块 ${nextMod.index}：${nextMod.title}`);
    } else {
      await callTool('app_update_progress', {
        rel_path: activeFile.rel_path,
        status: 'mastered',
        last_page: renderedPage?.page || 1,
      });
      showToast('本节全部模块已完成，已标记为「已掌握」');
      await refreshBootstrap();
    }
  };

  const openMistakeFromCurrentSlide = (croppedDataUrl = '') => {
    const courseName = activeFile ? activeFile.rel_path.split('/')[0].replace(/^\d+_/, '') : mCourse || '高等数学';
    setMEditingId('');
    setMCourse(courseName);
    setMTitle(activeFile ? `${activeFile.stem} P${renderedPage?.page || 1} 易错点` : '');
    setMQuestion(renderedPage?.text ? renderedPage.text.slice(0, 320) : '');
    setMAnswer('');
    setMTag(REASON_TAGS[0]);
    setMSourceFile(activeFile?.rel_path || '');
    setMSourcePage(renderedPage?.page || 0);
    setMImage(croppedDataUrl || renderedPage?.image_data_url || '');
    setMistakeModalOpen(true);
  };

  // Drag-to-crop mouse handlers
  const onSlideMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cropMode || !imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    dragStartRef.current = { x, y };
    setCropBox({ x, y, w: 0, h: 0 });
  };

  const onSlideMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cropMode || !dragStartRef.current || !imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    const curX = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const curY = Math.max(0, Math.min(e.clientY - rect.top, rect.height));
    const sx = dragStartRef.current.x;
    const sy = dragStartRef.current.y;
    setCropBox({
      x: Math.min(sx, curX),
      y: Math.min(sy, curY),
      w: Math.abs(curX - sx),
      h: Math.abs(curY - sy),
    });
  };

  const onSlideMouseUp = () => {
    if (!cropMode || !dragStartRef.current || !cropBox || !imgRef.current) {
      dragStartRef.current = null;
      return;
    }
    dragStartRef.current = null;
    if (cropBox.w < 18 || cropBox.h < 18) {
      setCropBox(null);
      return;
    }
    const img = imgRef.current;
    const scaleX = img.naturalWidth / img.clientWidth;
    const scaleY = img.naturalHeight / img.clientHeight;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(cropBox.w * scaleX);
    canvas.height = Math.round(cropBox.h * scaleY);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(
        img,
        cropBox.x * scaleX,
        cropBox.y * scaleY,
        cropBox.w * scaleX,
        cropBox.h * scaleY,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      const dataUrl = canvas.toDataURL('image/png');
      setCropMode(false);
      setCropBox(null);
      openMistakeFromCurrentSlide(dataUrl);
    }
  };

  const handleModalPaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              setMImage(reader.result);
              showToast('已从剪贴板粘贴截图');
            }
          };
          reader.readAsDataURL(blob);
          e.preventDefault();
          break;
        }
      }
    }
  };

  const handleSaveMistake = async () => {
    if (!mTitle.trim() || !mQuestion.trim()) {
      showToast('请填写标题和题目/易错点');
      return;
    }
    const saved = await callTool<MistakeCard>('app_save_mistake', {
      course: mCourse || '未分类',
      title: mTitle.trim(),
      question_md: mQuestion,
      answer_md: mAnswer,
      reason_tag: mTag,
      source_file: mSourceFile,
      source_page: mSourcePage,
      image_data_url: mImage,
      card_id: mEditingId,
    });
    if (saved) {
      setMistakeModalOpen(false);
      showToast('已保存错题卡并同步写入本地 Markdown');
      await refreshBootstrap();
    }
  };

  const handleSaveNote = async () => {
    if (!nTitle.trim() || !nContent.trim()) {
      showToast('请填写笔记标题和内容');
      return;
    }
    const saved = await callTool<StudyNote>('app_save_note', {
      course: nCourse || '未分类',
      title: nTitle.trim(),
      content_md: nContent,
      source_file: activeFile?.rel_path || '',
      source_page: renderedPage?.page || 0,
      note_id: nEditingId,
    });
    if (saved) {
      setNoteModalOpen(false);
      showToast('笔记已保存为本地 Markdown');
      await refreshBootstrap();
    }
  };

  const handleCycleStatus = async (file: CourseFile) => {
    const next = NEXT_STATUS[file.status] || 'learning';
    await callTool('app_update_progress', {
      rel_path: file.rel_path,
      status: next,
      last_page: file.last_page || 1,
    });
    setActiveFile((prev) => (prev && prev.rel_path === file.rel_path ? { ...prev, status: next } : prev));
    await refreshBootstrap();
  };

  const handleReviewRate = async (cardId: string, rating: 'forgot' | 'fuzzy' | 'mastered') => {
    await callTool('app_review_mistake', { card_id: cardId, rating });
    setReviewShowAnswer(false);
    showToast(
      rating === 'forgot'
        ? '已重置为明天再次复习'
        : rating === 'fuzzy'
          ? '已安排近期巩固复习'
          : '已掌握，下次复习间隔已延长',
    );
    await refreshBootstrap();
  };

  const handleAddExam = async () => {
    if (!examTitle.trim() || !examDate) {
      showToast('请填写考试名称和日期');
      return;
    }
    await callTool('app_upsert_exam', {
      course: examCourse || '综合',
      title: examTitle.trim(),
      exam_date: examDate,
      note: '',
    });
    setExamTitle('');
    setExamDate('');
    showToast('已添加考试倒计时');
    await refreshBootstrap();
  };

  const handleExportBackup = async () => {
    const res = await callTool<{ zip_path: string; file_count: number; size_mb: number }>('app_export_backup', {});
    if (res) {
      showToast(`已打包备份 ${res.file_count} 个文件 (${res.size_mb} MB)`);
    }
  };

  const courseNames = useMemo(() => data?.catalog.courses.map((c) => c.display_name) || [], [data]);

  const recentLearningFile = useMemo(() => {
    if (!data) return null;
    for (const c of data.catalog.courses) {
      const f = c.files.find((x) => x.status === 'learning');
      if (f) return { course: c, file: f };
    }
    return null;
  }, [data]);

  const filteredMistakes = useMemo(() => {
    if (!data) return [];
    return data.mistakes.filter((m) => {
      if (filterCourse !== '全部' && m.course !== filterCourse) return false;
      if (filterTag !== '全部' && m.reason_tag !== filterTag) return false;
      return true;
    });
  }, [data, filterCourse, filterTag]);

  const filteredNotes = useMemo(() => {
    if (!data) return [];
    return data.notes.filter((n) => filterCourse === '全部' || n.course === filterCourse);
  }, [data, filterCourse]);

  const nearestExam: ExamItem | undefined = useMemo(() => {
    if (!data?.exams?.length) return undefined;
    return data.exams.find((e) => e.days_left >= 0) || data.exams[0];
  }, [data]);

  const activeCourseInfo = useMemo(() => {
    if (!activeFile || !data) return null;
    const idx = data.catalog.courses.findIndex((c) => activeFile.rel_path.startsWith(`${c.name}/`));
    if (idx < 0) return null;
    return { course: data.catalog.courses[idx], color: getSubjectColor(idx) };
  }, [activeFile, data]);

  const fmtPomo = `${String(Math.floor(pomoSec / 60)).padStart(2, '0')}:${String(pomoSec % 60).padStart(2, '0')}`;
  const pomoProgress = (POMO_TOTAL - pomoSec) / POMO_TOTAL;
  const ringCircumference = 2 * Math.PI * 5.5;
  const isModularUI = slideMode === 'modular' && savedModules.length > 0 && Boolean(activeFile);

  const toggleBatchPaths = (paths: string[]) => {
    const next = new Set(batchPaths);
    const remove = paths.every((path) => next.has(path));
    for (const path of paths) {
      if (remove) next.delete(path);
      else next.add(path);
    }
    batch.update({ ...batchDraft, paths: [...next] });
  };

  const renderBatchCheckbox = (paths: string[], label: string) => {
    const count = paths.filter((path) => batchPaths.has(path)).length;
    return (
      <BatchSelectionCheckbox
        label={label}
        checked={count === paths.length}
        partial={count > 0 && count < paths.length}
        onChange={() => toggleBatchPaths(paths)}
      />
    );
  };

  const renderTreeFileRow = (file: CourseFile) => {
    const isActive = activeFile?.rel_path === file.rel_path;
    const selected = batchPaths.has(file.rel_path);
    return (
      <div
        key={file.rel_path}
        className={`file-row ${(batchActive ? selected : isActive) ? 'active' : ''}`}
        onClick={() => {
          if (batchActive) toggleBatchPaths([file.rel_path]);
          else void loadPage(file, file.last_page || 1, 'reader');
        }}
        title={file.rel_path}
      >
        {batchActive && renderBatchCheckbox([file.rel_path], `选择文件 ${file.name}`)}
        <span className={`status-dot ${file.status}`} />
        <span className="file-name">{file.stem}</span>
        <span className="ext-pill">{file.ext}</span>
      </div>
    );
  };

  const renderFolderNodes = (nodes: FolderTreeNode[], searchActive: boolean, depth = 0): React.ReactNode =>
    nodes.map((folder) => {
      const isFolderOpen = searchActive || Boolean(expandedFolders[folder.id]);
      const hasActiveDescendant =
        Boolean(activeFile) &&
        (folder.files.some((f) => f.rel_path === activeFile?.rel_path) ||
          (() => {
            const check = (n: FolderTreeNode): boolean =>
              n.files.some((f) => f.rel_path === activeFile?.rel_path) || n.folders.some(check);
            return check(folder);
          })());
      return (
        <div key={folder.id} className={`tree-folder ${isFolderOpen ? 'is-open' : ''}`}>
          <div
            className={`folder-header depth-${Math.min(depth, 2)} ${isFolderOpen ? 'open' : ''} ${hasActiveDescendant ? 'has-active' : ''}`}
            onClick={() =>
              setExpandedFolders((prev) => ({
                ...prev,
                [folder.id]: !prev[folder.id],
              }))
            }
            title={folder.name}
          >
            <BatchTreeChevron label={folder.name} open={isFolderOpen} size={12} interactive={batchActive} />
            {isFolderOpen ? (
              <FolderOpen size={13} className="folder-icon open" />
            ) : (
              <Folder size={13} className="folder-icon" />
            )}
            <span className="folder-name">{folder.name}</span>
            <span className="folder-count">{folder.totalCount}</span>
            {batchActive && renderBatchCheckbox(folder.filePaths, `选择文件夹 ${folder.name}（${folder.filePaths.length} 份课件）`)}
          </div>

          <div className={`accordion-body ${isFolderOpen ? 'open' : ''}`} inert={batchActive && !isFolderOpen}>
            <div className="accordion-inner tree-branch">
              {folder.folders.length > 0 && renderFolderNodes(folder.folders, searchActive, depth + 1)}
              {folder.files.map(renderTreeFileRow)}
            </div>
          </div>
        </div>
      );
    });

  const renderSlidePreviewContent = () => {
    if (aiSplitting) {
      return (
        <div className="ai-pulse-card">
          <div className="orbital-loader">
            <div className="orbital-ring" />
            <div className="orbital-core">
              <Sparkles size={15} />
            </div>
          </div>
          <h3 style={{ margin: 0, fontSize: 17, letterSpacing: '-0.02em' }}>
            正在按知识点拆分模块…
          </h3>
          <p style={{ margin: 0, fontSize: 12.8, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            已把整份课件发给左侧 AI 深度通读。拆分完成后，右侧会自动切换为全套「模块化精讲路线图」界面。
          </p>
          <div className="ai-step-list">
            <div className="ai-step-item">
              <span className="ai-step-dot" /> 1. 读取整份课件目录与各页知识脉络
            </div>
            <div className="ai-step-item">
              <span className="ai-step-dot" style={{ animationDelay: '0.25s' }} /> 2. 按前置依赖由浅入深规划 3–6 个模块
            </div>
            <div className="ai-step-item">
              <span className="ai-step-dot" style={{ animationDelay: '0.5s' }} /> 3. 写入学习目标并自动切换模块 UI
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <button
              className="btn btn-subtle-accent"
              onClick={async () => {
                if (!activeFile) return;
                const res = await fetchSavedModules(activeFile.rel_path);
                if (res?.has_modules) {
                  setAiSplitting(false);
                  setSlideMode('modular');
                  setSidebarOpen(false);
                  showToast(`已载入 ${res.modules.length} 个 AI 学习模块`);
                } else {
                  showToast('AI 还在分析中，请稍候几秒再试');
                }
              }}
            >
              <RefreshCw size={13} /> 立即检查结果
            </button>
            <button className="btn" onClick={() => setAiSplitting(false)}>
              先返回阅读
            </button>
          </div>
        </div>
      );
    }

    if (pageLoading) {
      return (
        <div className="slide-skeleton">
          <RefreshCw size={22} className="spin" style={{ color: 'var(--accent)' }} />
          <div style={{ fontWeight: 600 }}>正在高清渲染课件画面…</div>
          <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)' }}>
            首次打开 PPT 需调用本机 WPS 转换缓存，后续翻页秒开
          </div>
        </div>
      );
    }

    if (!renderedPage) return null;

    if (renderedPage.image_data_url) {
      return (
        <div
          key={`${activeFile?.rel_path}#${renderedPage.page}`}
          className="slide-frame"
          style={{ cursor: cropMode ? 'crosshair' : 'default' }}
          onMouseDown={onSlideMouseDown}
          onMouseMove={onSlideMouseMove}
          onMouseUp={onSlideMouseUp}
        >
          <img
            ref={imgRef}
            className="slide-img"
            src={renderedPage.image_data_url}
            alt={renderedPage.file_name}
            draggable={false}
          />
          {cropBox && (
            <div
              className="crop-rect"
              style={{
                left: cropBox.x,
                top: cropBox.y,
                width: cropBox.w,
                height: cropBox.h,
              }}
            />
          )}
        </div>
      );
    }

    return (
      <div key={`${activeFile?.rel_path}#text`} className="doc-card">
        <MathMarkdown content={renderedPage.text || '（本页无文本内容）'} />
      </div>
    );
  };

  return (
    <div className="app-shell">
      {/* Precision Matte Topbar */}
      <header className="topbar">
          <div className="brand">
            <div className="brand-mark">
              <BookOpen size={15} />
            </div>
            <div className="brand-text">
              <span className="brand-name">阿B的学习之旅</span>
              <span className="brand-sub">Study Studio · {data?.catalog.total_files ?? 0} 份本地课件</span>
            </div>
          </div>

          <nav className="segmented" ref={segWrapRef}>
            <div
              className="seg-indicator"
              style={{
                transform: `translateX(${indicator.left}px)`,
                width: `${indicator.width}px`,
              }}
            />
            {TABS.map((t) => (
              <button
                key={t.key}
                ref={(el) => {
                  segBtnRefs.current[t.key] = el;
                }}
                className={`seg-btn ${tab === t.key ? 'active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.key === 'review' && dueMistakes.length > 0 && <span className="badge">{dueMistakes.length}</span>}
              </button>
            ))}
          </nav>

          <div className="top-widgets">
            {visual && (
              <button className="pill" onClick={() => setVisualOpen(true)}>
                <Eye size={13} /> <span>示意图</span>
              </button>
            )}
            <button className="pill" onClick={() => setTab('overview')} title="管理考试倒计时">
              <Calendar size={13} />
              <span>
                {nearestExam
                  ? `${nearestExam.title} ${nearestExam.days_left >= 0 ? `${nearestExam.days_left}天` : '已过'}`
                  : '考试倒计时'}
              </span>
            </button>

            <button
              className={`pill pomo-pill ${pomoRunning ? 'accent running' : ''}`}
              onClick={() => setPomoRunning((v) => !v)}
              title="点击开始或暂停 25 分钟番茄钟"
            >
              <svg className="pomo-ring" viewBox="0 0 14 14">
                <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.6" />
                <circle
                  cx="7"
                  cy="7"
                  r="5.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringCircumference * (1 - pomoProgress)}
                />
              </svg>
              {pomoRunning ? <Pause size={11} /> : <Play size={11} />}
              <span>{fmtPomo}</span>
            </button>

            {pomoSec !== POMO_TOTAL && (
              <button
                className="icon-btn"
                onClick={() => {
                  setPomoRunning(false);
                  setPomoSec(POMO_TOTAL);
                }}
                title="重置番茄钟"
              >
                <RotateCcw size={13} />
              </button>
            )}

            <button
              className="icon-btn"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              title="切换雾白紫玉 / 黑曜暮紫"
            >
              {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            </button>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="main-area">
          {/* TAB 1: SLIDES — Two Dedicated Full UI Modes */}
          {tab === 'slides' && (
            <>
              {/* FULL MODULAR STUDY UI (Activated only after AI splits modules!) */}
              {isModularUI && activeFile ? (
                <div className="modular-layout" key="ui-modular">
                  {/* Left Stepped Progressive Roadmap Rail */}
                  <aside className="roadmap-rail">
                    <div className="roadmap-head">
                      <div className="roadmap-title-row">
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 13,
                            fontWeight: 700,
                          }}
                        >
                          <LayoutGrid size={14} style={{ color: 'var(--accent)' }} />
                          <span>循序渐进模块路线</span>
                        </span>
                        <button
                          className="icon-btn"
                          style={{ width: 26, height: 26, borderRadius: 8 }}
                          onClick={() => void handleTriggerAiSplit()}
                          title="让 AI 重新按知识点拆分模块"
                        >
                          <RefreshCw size={12} />
                        </button>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        <span>{activeFile.stem}</span>
                        <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 620 }}>
                          {doneModuleIndices.length}/{savedModules.length}
                        </span>
                      </div>

                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${savedModules.length ? Math.round((doneModuleIndices.length / savedModules.length) * 100) : 0}%`,
                          }}
                        />
                      </div>

                      <button
                        className="btn"
                        style={{ justifyContent: 'center', padding: '6px 10px', fontSize: 12 }}
                        onClick={() => {
                          setSlideMode('reader');
                          setSidebarOpen(true);
                        }}
                      >
                        <ArrowLeft size={13} /> 返回课程目录 / 自由精读
                      </button>
                    </div>

                    <div className="roadmap-timeline">
                      {savedModules.map((mod) => {
                        const isActive = activeModule?.index === mod.index;
                        const isDone = doneModuleIndices.includes(mod.index);
                        return (
                          <div
                            key={mod.index}
                            className={`roadmap-node ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}`}
                            onClick={() => void loadPage(activeFile, mod.start_page, 'modular')}
                          >
                            <div className="roadmap-step-col">
                              <span className="roadmap-badge">
                                {isDone ? <Check size={13} /> : String(mod.index).padStart(2, '0')}
                              </span>
                            </div>
                            <div className="roadmap-node-body">
                              <div className="roadmap-node-title">{mod.title}</div>
                              {(mod.goal || mod.summary) && (
                                <div className="roadmap-node-goal">{mod.goal || mod.summary}</div>
                              )}
                              <div className="roadmap-node-foot">
                                <span style={{ fontSize: 11, color: 'var(--text-tertiary)', fontVariantNumeric: 'tabular-nums' }}>
                                  P{mod.start_page}
                                  {mod.end_page > mod.start_page ? `–${mod.end_page}` : ''} · {mod.page_count}页
                                </span>
                                <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                                  <button
                                    className="mod-mini-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void loadPage(activeFile, mod.start_page, 'modular');
                                      handleTeachModule(mod);
                                    }}
                                  >
                                    <Sparkles size={10} /> 讲此模块
                                  </button>
                                  <button
                                    className={`mod-check ${isDone ? 'checked' : ''}`}
                                    onClick={(e) => void handleToggleModuleDone(e, mod.index)}
                                    title={isDone ? '取消已完成' : '标记已掌握'}
                                  >
                                    {isDone && <Check size={11} />}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </aside>

                  {/* Right Focused Module Stage */}
                  <section className="stage">
                    {activeModule && (
                      <div className="module-hero-bar">
                        <div className="module-hero-top">
                          <div className="module-hero-title">
                            <span className="tag">
                              模块 {activeModule.index} / {savedModules.length}
                            </span>
                            <span>{activeModule.title}</span>
                          </div>

                          <div className="stage-controls">
                            {renderedPage && renderedPage.total_pages > 1 && (
                              <div className="pager-pill" title="支持键盘左右方向键翻页">
                                <button
                                  className="icon-btn"
                                  disabled={pageLoading || renderedPage.page <= 1}
                                  onClick={() => void loadPage(activeFile, renderedPage.page - 1, 'modular')}
                                >
                                  <ChevronLeft size={14} />
                                </button>
                                <input
                                  className="page-input"
                                  value={pageInput}
                                  onChange={(e) => setPageInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      const n = parseInt(pageInput, 10);
                                      if (!Number.isNaN(n)) void loadPage(activeFile, n, 'modular');
                                    }
                                  }}
                                />
                                <span
                                  style={{
                                    fontSize: 11.5,
                                    color: 'var(--text-tertiary)',
                                    paddingRight: 4,
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  / {renderedPage.total_pages}
                                </span>
                                <button
                                  className="icon-btn"
                                  disabled={pageLoading || renderedPage.page >= renderedPage.total_pages}
                                  onClick={() => void loadPage(activeFile, renderedPage.page + 1, 'modular')}
                                >
                                  <ChevronRight size={14} />
                                </button>
                              </div>
                            )}

                            {renderedPage?.image_data_url && (
                              <button
                                className={`pill ${cropMode ? 'accent' : ''}`}
                                onClick={() => {
                                  setCropMode((v) => !v);
                                  setCropBox(null);
                                  if (!cropMode) showToast('在课件画面上拖拽框选题目即可截图入错题本');
                                }}
                              >
                                <Crop size={13} />
                                <span>{cropMode ? '框选中…' : '框选截题'}</span>
                              </button>
                            )}

                            <button
                              className="icon-btn"
                              onClick={() => void callTool('app_open_external', { rel_path: activeFile.rel_path })}
                              title="用 WPS / 默认软件打开原件"
                            >
                              <ExternalLink size={13} />
                            </button>
                          </div>
                        </div>

                        {(activeModule.goal || activeModule.summary) && (
                          <p className="module-hero-goal">学习目标：{activeModule.goal || activeModule.summary}</p>
                        )}

                        {activeModule.key_points && activeModule.key_points.length > 0 && (
                          <div className="kp-row">
                            {activeModule.key_points.map((kp) => (
                              <span key={kp} className="kp-pill">
                                {kp}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="stage-canvas">{renderSlidePreviewContent()}</div>

                    {!aiSplitting && activeModule && (
                      <footer className="command-footer">
                        <div className="footer-status">
                          {teachingNotice ? (
                            <>
                              <span className="teaching-wave" aria-hidden="true">
                                <span />
                                <span />
                                <span />
                              </span>
                              <span style={{ color: 'var(--accent)', fontWeight: 560 }}>{teachingNotice}</span>
                            </>
                          ) : (
                            <span>
                              当前位于模块 {activeModule.index}（P{activeModule.start_page}
                              {activeModule.end_page > activeModule.start_page ? `–${activeModule.end_page}` : ''}）
                            </span>
                          )}
                        </div>
                        <div className="footer-actions">
                          <div className="mode-bar" title="切换 AI 深度讲解风格（所有模式均不简略）">
                            {TEACHING_MODES.map((m) => (
                              <button
                                key={m.key}
                                className={`mode-chip ${teachingMode === m.key ? 'active' : ''}`}
                                onClick={() => void handleChangeTeachingMode(m.key)}
                                title={m.tip}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                          <button
                            className="btn btn-primary"
                            onClick={() => handleTeachModule(activeModule)}
                            disabled={pageLoading}
                          >
                            <Sparkles size={13} />
                            <span>精讲本模块</span>
                          </button>
                          <button
                            className="btn btn-subtle-accent"
                            onClick={handleTeachCurrentPage}
                            disabled={pageLoading}
                          >
                            <FileText size={13} /> 精讲本页 P{renderedPage?.page || 1}
                          </button>
                          <button className="btn" onClick={() => void handleNextModule()} disabled={pageLoading}>
                            <SkipForward size={13} />
                            {activeModule.index < savedModules.length ? '下一模块' : '完成本节'}
                          </button>
                          <button className="btn" onClick={() => handleQuiz(activeModule)} disabled={pageLoading}>
                            <Target size={13} /> 测验
                          </button>
                          <button className="btn" onClick={() => openMistakeFromCurrentSlide()} disabled={pageLoading}>
                            <Plus size={13} /> 错题本
                          </button>
                        </div>
                      </footer>
                    )}
                  </section>
                </div>
              ) : (
                /* DEFAULT CLEAN READER MODE (No auto-splitting — user clicks AI Split when ready!) */
                <>
                  <aside className={`sidebar ${sidebarOpen ? '' : 'collapsed'}`}>
                    <div className="sidebar-head">
                      <span className="sidebar-label">
                        课程目录 · {data?.catalog.courses.length ?? 0} 门
                      </span>
                      <div className="sidebar-head-actions">
                        <button
                          className={`btn batch-toggle ${batchActive ? 'btn-subtle-accent' : ''}`}
                          aria-pressed={batchActive}
                          disabled={!batch.ready || (!data?.catalog.total_files && !batch.draft)}
                          onClick={() => {
                            if (batchActive) endBatchSelection();
                            else setBatchRoot(catalogRoot);
                          }}
                        >
                          <SquareCheck size={12} /> {batchActive ? '退出多选' : batch.draft ? '继续草稿' : '批量选择'}
                        </button>
                        <button
                          className="icon-btn"
                          onClick={() => {
                            setFolderInput(data?.courseware_root || data?.catalog.root || '');
                            setFolderModalOpen(true);
                          }}
                          title="选择或切换本地课件文件夹"
                        >
                          <FolderOpen size={13} />
                        </button>
                        <button
                          className="icon-btn"
                          onClick={() => void handleRefreshCatalog()}
                          disabled={refreshingCatalog}
                          title="实时重新扫描当前文件夹"
                        >
                          <RefreshCw size={12.5} className={refreshingCatalog ? 'spin' : ''} />
                        </button>
                      </div>
                    </div>

                    <div
                      className="root-bar"
                      onClick={() => {
                        setFolderInput(data?.courseware_root || data?.catalog.root || '');
                        setFolderModalOpen(true);
                      }}
                      title={data?.courseware_root || data?.catalog.root || '点击选择本地课件文件夹'}
                    >
                      <Folder size={12} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                      <span className="root-bar-path">
                        {data?.courseware_root || data?.catalog.root || '未选择课件目录'}
                      </span>
                      <span className="root-bar-tag">切换</span>
                    </div>

                    <div className="search-box">
                      <Search size={13} style={{ color: 'var(--text-tertiary)' }} />
                      <input
                        placeholder="搜索章节或课件..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </div>

                    <div className="course-tree">
                      {loading && !data && <div className="empty-state">正在扫描本地课件库...</div>}
                      {data?.catalog.courses.map((course, idx) => {
                        const q = search.trim().toLowerCase();
                        const { rootFiles, folders } = buildFolderTree(course.name, course.files, q);
                        if (q && rootFiles.length === 0 && folders.length === 0) return null;
                        const isOpen = Boolean(expandedCourses[course.name]) || Boolean(q);
                        const dotColor = getSubjectColor(idx);
                        const isActiveCourse = Boolean(activeFile?.rel_path.startsWith(`${course.name}/`));
                        const coursePct = course.file_count
                          ? Math.round((course.mastered_count / course.file_count) * 100)
                          : 0;

                        return (
                          <div
                            key={course.name}
                            className={`course-section ${isOpen ? 'is-open' : ''} ${isActiveCourse ? 'is-active' : ''}`}
                          >
                            <div
                              className={`course-header ${isOpen ? 'open' : ''} ${isActiveCourse ? 'active-course' : ''}`}
                              onClick={() =>
                                setExpandedCourses((prev) => ({ ...prev, [course.name]: !prev[course.name] }))
                              }
                            >
                              <span className="course-title-wrap">
                                <BatchTreeChevron label={course.display_name} open={isOpen} size={13} interactive={batchActive} />
                                <span className="subject-dot" style={{ background: dotColor }} />
                                <span className="course-title-text">{course.display_name}</span>
                              </span>
                              <span className="course-meta-pill">
                                {course.mastered_count}/{course.file_count}
                              </span>
                              {batchActive && renderBatchCheckbox(
                                course.files.map((file) => file.rel_path),
                                `选择课程 ${course.display_name}（${course.file_count} 份课件）`,
                              )}
                            </div>

                            {coursePct > 0 && (
                              <div className="course-mini-track">
                                <div className="course-mini-fill" style={{ width: `${coursePct}%` }} />
                              </div>
                            )}

                            <div className={`accordion-body ${isOpen ? 'open' : ''}`} inert={batchActive && !isOpen}>
                              <div className="accordion-inner course-branch">
                                {renderFolderNodes(folders, Boolean(q), 0)}
                                {rootFiles.map(renderTreeFileRow)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {batchActive && (
                      <div className="batch-shelf">
                        <BatchDraftStatus batch={batch} />
                        {missingBatchFiles.length > 0 && (
                          <div className="batch-feedback">{missingBatchFiles.length} 份课件已移动或删除</div>
                        )}
                        <div className="batch-selection-bar">
                          <span role="status">已选 {batchFiles.length} 份课件</span>
                          {batch.draft && <button className="btn" onClick={() => batch.clear()}>清空</button>}
                          <button
                            className="btn btn-primary"
                            disabled={!batchFiles.length && !missingBatchFiles.length}
                            onClick={() => setBatchDialogOpen(true)}
                          >
                            下一步 <ArrowRight size={12} />
                          </button>
                        </div>
                      </div>
                    )}
                    {!batchActive && catalogRoot && batch.status === 'error' && <BatchDraftStatus batch={batch} />}
                  </aside>

                  <section className="stage view-enter" key="ui-reader">
                    <div className="stage-header">
                      <div className="stage-title-group">
                        <button
                          className="icon-btn"
                          onClick={() => setSidebarOpen((v) => !v)}
                          title="折叠或展开课程目录"
                        >
                          <PanelLeft size={14} />
                        </button>

                        {activeFile ? (
                          <div className="stage-title-stack">
                            <div className="stage-crumb">
                              {activeCourseInfo && (
                                <>
                                  <span
                                    className="subject-dot"
                                    style={{ background: activeCourseInfo.color, width: 6, height: 6 }}
                                  />
                                  <span>{activeCourseInfo.course.display_name}</span>
                                  {activeFile.group && <span>/ {activeFile.group}</span>}
                                </>
                              )}
                            </div>
                            <span className="stage-title">{activeFile.stem}</span>
                          </div>
                        ) : (
                          <span className="stage-title">工作台首页</span>
                        )}

                        {activeFile && (
                          <button
                            className="pill"
                            onClick={() => void handleCycleStatus(activeFile)}
                            title="点击切换掌握状态"
                          >
                            <span className={`status-dot ${activeFile.status}`} />
                            <span>{STATUS_LABEL[activeFile.status]}</span>
                          </button>
                        )}

                        {activeFile && savedModules.length > 0 && !aiSplitting && (
                          <button
                            className="pill accent"
                            onClick={() => {
                              setSlideMode('modular');
                              setSidebarOpen(false);
                            }}
                            title="本节已有 AI 拆好的知识点模块，点击切换全套模块精讲界面"
                          >
                            <LayoutGrid size={12} />
                            <span>进入模块精讲 ({savedModules.length}个)</span>
                          </button>
                        )}
                      </div>

                      {activeFile && (
                        <div className="stage-controls">
                          {renderedPage && renderedPage.total_pages > 1 && (
                            <div className="pager-pill" title="支持键盘左右方向键翻页">
                              <button
                                className="icon-btn"
                                disabled={pageLoading || renderedPage.page <= 1}
                                onClick={() => void loadPage(activeFile, renderedPage.page - 1, 'reader')}
                              >
                                <ChevronLeft size={14} />
                              </button>
                              <input
                                className="page-input"
                                value={pageInput}
                                onChange={(e) => setPageInput(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    const n = parseInt(pageInput, 10);
                                    if (!Number.isNaN(n)) void loadPage(activeFile, n, 'reader');
                                  }
                                }}
                              />
                              <span
                                style={{
                                  fontSize: 11.5,
                                  color: 'var(--text-tertiary)',
                                  paddingRight: 4,
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                / {renderedPage.total_pages}
                              </span>
                              <button
                                className="icon-btn"
                                disabled={pageLoading || renderedPage.page >= renderedPage.total_pages}
                                onClick={() => void loadPage(activeFile, renderedPage.page + 1, 'reader')}
                              >
                                <ChevronRight size={14} />
                              </button>
                            </div>
                          )}

                          {renderedPage?.image_data_url && (
                            <button
                              className={`pill ${cropMode ? 'accent' : ''}`}
                              onClick={() => {
                                setCropMode((v) => !v);
                                setCropBox(null);
                                if (!cropMode) showToast('在课件画面上拖拽框选题目即可截图入错题本');
                              }}
                            >
                              <Crop size={13} />
                              <span>{cropMode ? '框选中…' : '框选截题'}</span>
                            </button>
                          )}

                          <button
                            className="icon-btn"
                            onClick={() => void callTool('app_open_external', { rel_path: activeFile.rel_path })}
                            title="用 WPS / 默认软件打开原件"
                          >
                            <ExternalLink size={13} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="stage-canvas">
                      {!activeFile ? (
                        <div className="launchpad">
                          <div className="launchpad-hero">
                            <h2>选一门课，自由精读或让 AI 按知识点拆模块</h2>
                            <p>
                              打开任意 PPT 或 PDF 后，既可以一键切换 4 套深度讲解模式（直觉沉浸 / 故事脉络 / 考场通关 / 苏格拉底），也可以点「AI 智能拆模块」让我通读整节、按由浅入深的知识点拆好学习路线。
                            </p>
                          </div>

                          {(!data?.courseware_root && (!data || data.catalog.total_files === 0)) && (
                            <div className="resume-banner" onClick={() => setFolderModalOpen(true)}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                                <span className="resume-kicker">首次使用 · 绑定本地课件库</span>
                                <strong style={{ fontSize: 14.5 }}>
                                  选择一个存放 PPT / PDF 课件的本地文件夹，立刻自动生成课程目录树
                                </strong>
                              </div>
                              <span className="btn btn-primary">
                                选择文件夹 <ArrowRight size={13} className="btn-arrow" />
                              </span>
                            </div>
                          )}

                          {recentLearningFile && (
                            <div
                              className="resume-banner"
                              onClick={() => {
                                setExpandedCourses((p) => ({ ...p, [recentLearningFile.course.name]: true }));
                                void loadPage(recentLearningFile.file, recentLearningFile.file.last_page || 1, 'reader');
                              }}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                                <span className="resume-kicker">
                                  继续上次学习 · {recentLearningFile.course.display_name}
                                </span>
                                <strong
                                  style={{
                                    fontSize: 14.5,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                >
                                  {recentLearningFile.file.stem}（第 {recentLearningFile.file.last_page} 页）
                                </strong>
                              </div>
                              <span className="btn btn-primary">
                                继续阅读 <ArrowRight size={13} className="btn-arrow" />
                              </span>
                            </div>
                          )}

                          <div className="subject-grid">
                            {data?.catalog.courses.map((c, idx) => {
                              const pct = c.file_count ? Math.round((c.mastered_count / c.file_count) * 100) : 0;
                              const color = getSubjectColor(idx);
                              return (
                                <button
                                  key={c.name}
                                  className="subject-tile"
                                  onClick={() => {
                                    setSidebarOpen(true);
                                    setExpandedCourses({ [c.name]: true });
                                    const preferred =
                                      c.files.find((f) => f.ext === 'pdf' || f.ext === 'pptx') || c.files[0];
                                    if (preferred) void loadPage(preferred, preferred.last_page || 1, 'reader');
                                  }}
                                >
                                  <div className="subject-tile-top">
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                      <span className="subject-dot" style={{ background: color, width: 9, height: 9 }} />
                                      <span className="subject-tile-name">{c.display_name}</span>
                                    </span>
                                    <span className="subject-tile-sub">{c.file_count} 份</span>
                                  </div>
                                  <div className="progress-track">
                                    <div className="progress-fill" style={{ width: `${pct}%`, background: color }} />
                                  </div>
                                  <span className="subject-tile-sub">
                                    已掌握 {c.mastered_count} · 学习中 {c.learning_count}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        renderSlidePreviewContent()
                      )}
                    </div>

                    {/* Embedded Matte Reader Footer */}
                    {activeFile && !aiSplitting && (
                      <footer className="command-footer">
                        <div className="footer-status">
                          {teachingNotice ? (
                            <>
                              <span className="teaching-wave" aria-hidden="true">
                                <span />
                                <span />
                                <span />
                              </span>
                              <span style={{ color: 'var(--accent)', fontWeight: 560 }}>{teachingNotice}</span>
                            </>
                          ) : (
                            <span>
                              第 {renderedPage?.page || 1} / {renderedPage?.total_pages || 1} 页 · 支持键盘 ← / → 翻页
                            </span>
                          )}
                        </div>
                        <div className="footer-actions">
                          <div className="mode-bar" title="切换 AI 深度讲解风格（所有模式均不简略）">
                            {TEACHING_MODES.map((m) => (
                              <button
                                key={m.key}
                                className={`mode-chip ${teachingMode === m.key ? 'active' : ''}`}
                                onClick={() => void handleChangeTeachingMode(m.key)}
                                title={m.tip}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>
                          {savedModules.length > 0 ? (
                            <button
                              className="btn btn-primary"
                              onClick={() => {
                                setSlideMode('modular');
                                setSidebarOpen(false);
                              }}
                              disabled={pageLoading}
                            >
                              <LayoutGrid size={13} /> 进入模块精讲 ({savedModules.length}个)
                            </button>
                          ) : (
                            <button
                              className="btn btn-primary"
                              onClick={() => void handleTriggerAiSplit()}
                              disabled={pageLoading}
                            >
                              <Sparkles size={13} /> AI 智能拆模块
                            </button>
                          )}
                          <button
                            className="btn btn-subtle-accent"
                            onClick={handleTeachCurrentPage}
                            disabled={pageLoading}
                          >
                            <FileText size={13} /> 精讲本页{renderedPage ? ` P${renderedPage.page}` : ''}
                          </button>
                          <button className="btn" onClick={() => handleQuiz(null)} disabled={pageLoading}>
                            <Target size={13} /> 出 3 题
                          </button>
                          <button className="btn" onClick={() => openMistakeFromCurrentSlide()} disabled={pageLoading}>
                            <Plus size={13} /> 错题本
                          </button>
                        </div>
                      </footer>
                    )}
                  </section>
                </>
              )}
            </>
          )}

          {/* TAB 2: MISTAKES & NOTES */}
          {tab === 'mistakes' && (
            <section className="page-scroll view-enter" key="tab-mistakes">
              <div className="section-header">
                <div>
                  <h2 className="section-title">错题本与公式笔记</h2>
                  <p className="section-desc">所有卡片与讲课总结实时存为本地 Markdown + PNG，随时自由迁移。</p>
                </div>

                {subTab === 'mistakes' ? (
                  <button className="btn btn-primary" onClick={() => openMistakeFromCurrentSlide('')}>
                    <Plus size={14} /> 新建错题卡
                  </button>
                ) : (
                  <button
                    className="btn btn-primary"
                    onClick={() => {
                      setNEditingId('');
                      setNTitle('');
                      setNContent('');
                      setNoteModalOpen(true);
                    }}
                  >
                    <Plus size={14} /> 新建公式笔记
                  </button>
                )}
              </div>

              <div className="toolbar-row">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div className="segmented">
                    <button
                      className={`seg-btn ${subTab === 'mistakes' ? 'active' : ''}`}
                      style={subTab === 'mistakes' ? { background: 'var(--glass-elevated)' } : undefined}
                      onClick={() => setSubTab('mistakes')}
                    >
                      错题卡 ({data?.mistakes.length ?? 0})
                    </button>
                    <button
                      className={`seg-btn ${subTab === 'notes' ? 'active' : ''}`}
                      style={subTab === 'notes' ? { background: 'var(--glass-elevated)' } : undefined}
                      onClick={() => setSubTab('notes')}
                    >
                      讲课笔记 ({data?.notes.length ?? 0})
                    </button>
                  </div>

                  <select
                    className="select"
                    style={{ width: 'auto', minWidth: 118 }}
                    value={filterCourse}
                    onChange={(e) => setFilterCourse(e.target.value)}
                  >
                    <option value="全部">全部课程</option>
                    {courseNames.map((cn) => (
                      <option key={cn} value={cn}>
                        {cn}
                      </option>
                    ))}
                  </select>

                  {subTab === 'mistakes' && (
                    <select
                      className="select"
                      style={{ width: 'auto', minWidth: 108 }}
                      value={filterTag}
                      onChange={(e) => setFilterTag(e.target.value)}
                    >
                      <option value="全部">全部错因</option>
                      {REASON_TAGS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {subTab === 'mistakes' && (
                <>
                  {filteredMistakes.length === 0 ? (
                    <div className="empty-state">
                      还没有错题卡。可在「课件」页点击顶部「框选截题」直接拖框录题，或点右上角新建（支持 Ctrl+V 贴图与 LaTeX 公式）。
                    </div>
                  ) : (
                    <div className="cards-grid">
                      {filteredMistakes.map((m) => {
                        const shown = Boolean(revealedIds[m.id]);
                        return (
                          <article className="card interactive" key={m.id}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                              <h4 className="card-title">{m.title}</h4>
                              <button
                                className="icon-btn btn-danger"
                                style={{ width: 26, height: 26 }}
                                onClick={async () => {
                                  await callTool('app_delete_mistake', { card_id: m.id });
                                  showToast('已删除错题卡');
                                  await refreshBootstrap();
                                }}
                                title="删除"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>

                            <div className="tag-row">
                              <span className="tag">{m.course}</span>
                              <span className="tag neutral">{m.reason_tag}</span>
                              <span className="tag neutral">下次复习 {m.next_review_date}</span>
                            </div>

                            <MathMarkdown content={m.question_md} />
                            {m.image_data_url && <img className="card-img" src={m.image_data_url} alt={m.title} />}

                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 'auto' }}>
                              <button
                                className="btn"
                                onClick={() => setRevealedIds((p) => ({ ...p, [m.id]: !p[m.id] }))}
                              >
                                <Eye size={13} /> {shown ? '收起解析' : '展开解析'}
                              </button>
                              <button
                                className="btn"
                                onClick={() =>
                                  void sendToAgent(
                                    `【阿B的学习之旅 · 错题复盘】\n课程：${m.course}\n标题：${m.title}\n错因：${m.reason_tag}\n题目：\n${m.question_md}\n\n请帮我重新梳理这道题的核心思路，并出一道举一反三的变式题。`,
                                  )
                                }
                              >
                                <Sparkles size={13} /> 再讲一遍
                              </button>
                            </div>

                            {shown && (
                              <div className="answer-box">
                                <MathMarkdown content={m.answer_md || '（暂未填写解析）'} />
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {subTab === 'notes' && (
                <>
                  {filteredNotes.length === 0 ? (
                    <div className="empty-state">
                      还没有讲课笔记。每次听完我讲课后，直接说一句“把这页/这个模块总结记进笔记”，就会自动出现在这里。
                    </div>
                  ) : (
                    <div className="cards-grid">
                      {filteredNotes.map((n) => (
                        <article className="card interactive" key={n.id}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                            <h4 className="card-title">{n.title}</h4>
                            <button
                              className="icon-btn btn-danger"
                              style={{ width: 26, height: 26 }}
                              onClick={async () => {
                                await callTool('app_delete_note', { note_id: n.id });
                                showToast('已删除笔记');
                                await refreshBootstrap();
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                          <div className="tag-row">
                            <span className="tag">{n.course}</span>
                            {n.source_file && (
                              <span className="tag neutral">
                                {n.source_file.split('/').pop()} {n.source_page ? `P${n.source_page}` : ''}
                              </span>
                            )}
                          </div>
                          <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                            <MathMarkdown content={n.content_md} />
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* TAB 3: TODAY REVIEW (EBBINGHAUS) */}
          {tab === 'review' && (
            <section className="page-scroll view-enter" key="tab-review">
              {dueMistakes.length === 0 ? (
                <div className="empty-state">
                  <CheckCircle2 size={42} style={{ color: 'var(--green)', marginBottom: 12 }} />
                  <h3 style={{ margin: '0 0 8px', fontSize: 18 }}>今日艾宾浩斯复习全部清空</h3>
                  <p style={{ fontSize: 13, margin: 0, lineHeight: 1.6 }}>
                    回到「课件」页继续推进新模块，或在「错题与笔记」录入新的易错题。
                  </p>
                </div>
              ) : (
                (() => {
                  const card = dueMistakes[0];
                  return (
                    <div className="review-stage">
                      <div className="toolbar-row">
                        <div>
                          <h2 className="section-title">今日艾宾浩斯复习</h2>
                          <p className="section-desc">按记忆牢固程度打分，系统自动安排下一次回顾日期。</p>
                        </div>
                        <span className="pill accent">剩余 {dueMistakes.length} 题</span>
                      </div>

                      <div className="review-card" key={card.id}>
                        <div className="tag-row">
                          <span className="tag">{card.course}</span>
                          <span className="tag neutral">{card.reason_tag}</span>
                          <span className="tag neutral">第 {card.stage + 1} 阶</span>
                        </div>

                        <h3 style={{ margin: 0, fontSize: 18, letterSpacing: '-0.02em' }}>{card.title}</h3>
                        <MathMarkdown content={card.question_md} />
                        {card.image_data_url && (
                          <img
                            className="card-img"
                            style={{ maxHeight: 300 }}
                            src={card.image_data_url}
                            alt={card.title}
                          />
                        )}

                        {!reviewShowAnswer ? (
                          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                            <button className="btn btn-primary" onClick={() => setReviewShowAnswer(true)}>
                              <Eye size={14} /> 揭示答案与解析
                            </button>
                            <button
                              className="btn"
                              onClick={() =>
                                void sendToAgent(
                                  `【阿B的学习之旅 · 复习求助】我在艾宾浩斯复习「${card.title}」（${card.course}）时卡住了，题目：\n${card.question_md}\n请给我一点提示，先别直接剧透全部答案。`,
                                )
                              }
                            >
                              <Sparkles size={14} /> 给点启发提示
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="answer-box">
                              <MathMarkdown content={card.answer_md || '（暂未填写解析）'} />
                            </div>
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                              <button
                                className="btn"
                                style={{ background: 'var(--red)', color: '#fff', borderColor: 'transparent' }}
                                onClick={() => void handleReviewRate(card.id, 'forgot')}
                              >
                                忘了（明天重来）
                              </button>
                              <button className="btn btn-warn" onClick={() => void handleReviewRate(card.id, 'fuzzy')}>
                                模糊（缩短间隔）
                              </button>
                              <button
                                className="btn btn-success"
                                onClick={() => void handleReviewRate(card.id, 'mastered')}
                              >
                                掌握（进入下一阶）
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })()
              )}
            </section>
          )}

          {/* TAB 4: OVERVIEW */}
          {tab === 'overview' && (
            <section className="page-scroll view-enter" key="tab-overview">
              <div className="section-header">
                <div>
                  <h2 className="section-title">学习总览与备份</h2>
                  <p className="section-desc">实时追踪各科进度、专注时长与期末考试倒计时。</p>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn" onClick={() => void refreshBootstrap()}>
                    <RefreshCw size={13} /> 刷新课件库
                  </button>
                  <button className="btn btn-primary" onClick={() => void handleExportBackup()}>
                    <Download size={13} /> 导出 ZIP 备份
                  </button>
                </div>
              </div>

              <div className="stat-grid">
                <div className="stat-card">
                  <div className="stat-value">{data?.catalog.total_files ?? 0}</div>
                  <div className="stat-label">已归档课件</div>
                </div>
                <div className="stat-card">
                  <div className="stat-value">{data?.mistakes.length ?? 0}</div>
                  <div className="stat-label">错题卡（待复习 {dueMistakes.length}）</div>
                </div>
                <div className="stat-card">
                  <div className="stat-value">{data?.pomodoro.today_minutes ?? 0}m</div>
                  <div className="stat-label">今日专注（本周 {data?.pomodoro.week_minutes ?? 0}m）</div>
                </div>
                <div className="stat-card">
                  <div className="stat-value">{data?.notes.length ?? 0}</div>
                  <div className="stat-label">Markdown 讲课笔记</div>
                </div>
              </div>

              <div className="card">
                <h4 className="card-title">各科章节掌握进度</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {data?.catalog.courses.map((c, idx) => {
                    const pct = c.file_count ? Math.round((c.mastered_count / c.file_count) * 100) : 0;
                    const color = getSubjectColor(idx);
                    return (
                      <div key={c.name}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: 12.8,
                            marginBottom: 5,
                            alignItems: 'center',
                          }}
                        >
                          <span style={{ fontWeight: 620, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                            <span className="subject-dot" style={{ background: color }} />
                            {c.display_name}
                          </span>
                          <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                            掌握 {c.mastered_count} / 在学 {c.learning_count} / 共 {c.file_count}（{pct}%）
                          </span>
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%`, background: color }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="card">
                <h4 className="card-title">考试倒计时管理</h4>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <select
                    className="select"
                    style={{ width: 132 }}
                    value={examCourse}
                    onChange={(e) => setExamCourse(e.target.value)}
                  >
                    {courseNames.map((cn) => (
                      <option key={cn} value={cn}>
                        {cn}
                      </option>
                    ))}
                    <option value="综合">综合</option>
                  </select>
                  <input
                    className="input"
                    style={{ flex: 1, minWidth: 150 }}
                    placeholder="考试名称，如：高等数学期末"
                    value={examTitle}
                    onChange={(e) => setExamTitle(e.target.value)}
                  />
                  <input
                    className="input"
                    type="date"
                    style={{ width: 148 }}
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                  />
                  <button className="btn btn-primary" onClick={() => void handleAddExam()}>
                    <Plus size={13} /> 添加考试
                  </button>
                </div>

                {data && data.exams.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                    {data.exams.map((ex) => (
                      <div
                        key={ex.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '9px 12px',
                          borderRadius: 11,
                          background: 'var(--glass-chip)',
                        }}
                      >
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                          <span className="tag">{ex.course}</span>
                          <strong>{ex.title}</strong>
                          <span style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
                            {ex.exam_date}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                          <span
                            style={{
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              color: ex.days_left <= 7 ? 'var(--red)' : 'var(--accent)',
                            }}
                          >
                            {ex.days_left >= 0 ? `还剩 ${ex.days_left} 天` : '已结束'}
                          </span>
                          <button
                            className="icon-btn btn-danger"
                            style={{ width: 26, height: 26 }}
                            onClick={async () => {
                              await callTool('app_delete_exam', { exam_id: ex.id });
                              await refreshBootstrap();
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-tertiary)',
                  display: 'flex',
                  gap: 10,
                  alignItems: 'center',
                  flexWrap: 'wrap',
                }}
              >
                <FolderOpen size={13} />
                <span>数据目录：{data?.data_dir}</span>
                <span>连接状态：{connected ? 'MCP 已连接' : '连接中'}</span>
              </div>
            </section>
          )}
        </main>

        {/* Mistake Modal */}
        {mistakeModalOpen && (
          <div className="modal-backdrop" onPaste={handleModalPaste}>
            <div className="modal-card">
              <div className="toolbar-row">
                <h3 style={{ margin: 0, fontSize: 16 }}>收入错题本（支持 Ctrl+V 贴图与 LaTeX）</h3>
                <button className="btn" onClick={() => setMistakeModalOpen(false)}>
                  关闭
                </button>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <label className="field-label">课程</label>
                  <select className="select" value={mCourse} onChange={(e) => setMCourse(e.target.value)}>
                    {courseNames.map((cn) => (
                      <option key={cn} value={cn}>
                        {cn}
                      </option>
                    ))}
                    <option value="其他">其他</option>
                  </select>
                </div>
                <div style={{ flex: 1 }}>
                  <label className="field-label">错因标签</label>
                  <select className="select" value={mTag} onChange={(e) => setMTag(e.target.value)}>
                    {REASON_TAGS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="field-label">标题</label>
                <input
                  className="input"
                  placeholder="例如：分部积分选 u/dv 顺序易错"
                  value={mTitle}
                  onChange={(e) => setMTitle(e.target.value)}
                />
              </div>

              <div className="latex-bar">
                {LATEX_SNIPPETS.map((sn) => (
                  <button
                    key={sn.label}
                    className="latex-chip"
                    type="button"
                    onClick={() => {
                      if (activeField === 'q') setMQuestion((v) => `${v}${v ? ' ' : ''}${sn.code}`);
                      else setMAnswer((v) => `${v}${v ? ' ' : ''}${sn.code}`);
                    }}
                  >
                    {sn.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="field-label">题目与易错点（支持 $LaTeX$）</label>
                <textarea
                  className="textarea"
                  value={mQuestion}
                  onFocus={() => setActiveField('q')}
                  onChange={(e) => setMQuestion(e.target.value)}
                />
              </div>

              <div>
                <label className="field-label">解析与正确思路（复习时默认折叠）</label>
                <textarea
                  className="textarea"
                  value={mAnswer}
                  onFocus={() => setActiveField('a')}
                  onChange={(e) => setMAnswer(e.target.value)}
                />
              </div>

              {mQuestion && (
                <div className="answer-box">
                  <div style={{ fontSize: 11, color: 'var(--text-tertiary)', marginBottom: 4 }}>公式实时预览</div>
                  <MathMarkdown content={mQuestion} />
                </div>
              )}

              {mImage && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span className="field-label" style={{ margin: 0 }}>已附加截图</span>
                    <button className="btn btn-danger" style={{ padding: '4px 9px' }} onClick={() => setMImage('')}>
                      移除截图
                    </button>
                  </div>
                  <img className="card-img" src={mImage} alt="preview" />
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn" onClick={() => setMistakeModalOpen(false)}>
                  取消
                </button>
                <button className="btn btn-primary" onClick={() => void handleSaveMistake()}>
                  保存错题卡
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Note Modal */}
        {noteModalOpen && (
          <div className="modal-backdrop">
            <div className="modal-card">
              <div className="toolbar-row">
                <h3 style={{ margin: 0, fontSize: 16 }}>新建公式与讲课笔记</h3>
                <button className="btn" onClick={() => setNoteModalOpen(false)}>
                  关闭
                </button>
              </div>
              <div>
                <label className="field-label">课程</label>
                <select className="select" value={nCourse} onChange={(e) => setNCourse(e.target.value)}>
                  {courseNames.map((cn) => (
                    <option key={cn} value={cn}>
                      {cn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label">标题</label>
                <input className="input" value={nTitle} onChange={(e) => setNTitle(e.target.value)} />
              </div>
              <div>
                <label className="field-label">内容（Markdown + $LaTeX$）</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 150 }}
                  value={nContent}
                  onChange={(e) => setNContent(e.target.value)}
                />
              </div>
              {nContent && (
                <div className="answer-box">
                  <MathMarkdown content={nContent} />
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn" onClick={() => setNoteModalOpen(false)}>
                  取消
                </button>
                <button className="btn btn-primary" onClick={() => void handleSaveNote()}>
                  保存笔记
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Courseware Folder Switcher Modal */}
        {folderModalOpen && (
          <div className="modal-backdrop" onClick={() => setFolderModalOpen(false)}>
            <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
              <div className="toolbar-row">
                <h3 style={{ margin: 0, fontSize: 16 }}>选择或切换本地课件文件夹</h3>
                <button className="btn" onClick={() => setFolderModalOpen(false)}>
                  关闭
                </button>
              </div>
              <p style={{ margin: 0, fontSize: 12.4, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                左侧目录树会根据你选择的文件夹实时生成（支持按子目录自动分层，也支持根目录直放 PDF/PPTX）。切换目录后各目录的阅读进度与模块拆分独立保留，错题本与笔记跨目录汇总。
              </p>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-primary"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => void handleNativePickFolder()}
                  disabled={folderBusy}
                >
                  <FolderOpen size={14} />
                  <span>{folderBusy ? '正在打开系统文件夹选框…' : '打开系统文件夹选择框'}</span>
                </button>
                <button
                  className="btn"
                  onClick={() => void handleRefreshCatalog()}
                  disabled={refreshingCatalog}
                >
                  <RefreshCw size={13} className={refreshingCatalog ? 'spin' : ''} /> 刷新当前目录
                </button>
              </div>

              <div>
                <label className="field-label">或手动输入 / 粘贴本地文件夹路径</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="input"
                    placeholder="例如 D:\\Courseware 或 /Users/you/Documents/Slides"
                    value={folderInput}
                    onChange={(e) => setFolderInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleApplyFolderPath(folderInput);
                    }}
                  />
                  <button
                    className="btn btn-subtle-accent"
                    onClick={() => void handleApplyFolderPath(folderInput)}
                    disabled={folderBusy || !folderInput.trim()}
                  >
                    应用
                  </button>
                </div>
              </div>

              {(data?.recent_roots?.length ?? 0) > 0 && (
                <div>
                  <label className="field-label">最近使用的课件目录</label>
                  <div className="recent-root-list">
                    {data!.recent_roots!.map((rootItem) => {
                      const isCurrent = rootItem === (data?.courseware_root || data?.catalog.root);
                      return (
                        <button
                          key={rootItem}
                          className={`recent-root-row ${isCurrent ? 'active' : ''}`}
                          onClick={() => void handleApplyFolderPath(rootItem)}
                          disabled={folderBusy}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                            <Folder size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {rootItem}
                            </span>
                          </span>
                          <span style={{ fontSize: 10.5, flexShrink: 0 }}>
                            {isCurrent ? '当前目录' : '切换'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {visual && visualOpen && <StudyVisual data={visual} theme={theme} close={() => setVisualOpen(false)} />}

        {batchActive && (
          <BatchStudyDialog
            open={batchDialogOpen}
            files={batchFiles}
            missingFiles={missingBatchFiles}
            modes={TEACHING_MODES}
            draft={batchDraft}
            batch={batch}
            canMessage={canMessage}
            onBack={() => setBatchDialogOpen(false)}
            onSubmit={handleSendBatch}
          />
        )}

        {relayPrompt && (
          <div className="relay-card">
            <div className="relay-head">
              <span className="relay-title">
                <span className="relay-live-dot" />
                <span>{relayPrompt.title}</span>
              </span>
            </div>
            <p className="relay-hint">
              在 Codex 聊天右侧的插件菜单选择「阿B的学习之旅」，按钮即可直接发到当前聊天。使用独立网页时，可以粘贴指令，或在聊天中输入{' '}
              <span className="relay-short-cmd">{relayPrompt.shortCmd}</span>。
            </p>
            <div className="relay-actions">
              <button
                className="btn btn-subtle-accent"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(relayPrompt.prompt);
                    showToast('已重新复制到剪贴板');
                  } catch {
                    showToast('复制失败，请手动在左侧发短指令');
                  }
                }}
              >
                重新复制指令
              </button>
              <button className="btn" onClick={() => setRelayPrompt(null)}>
                知道了
              </button>
            </div>
          </div>
        )}

        {toast && <div className="toast">{toast}</div>}
      </div>
  );
}
