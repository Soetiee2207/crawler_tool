import { useCallback, useEffect, useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { Topbar, type AppTab, type WorkspaceMode } from "@/components/layout/Topbar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { AssetsCatalogPage } from "@/pages/AssetsCatalogPage";
import { AffiliatePage } from "@/pages/affiliate/AffiliatePage";
import { CrawlPage } from "@/pages/CrawlPage";
import { EditorPage } from "@/pages/editor/EditorPage";
import { LibraryPage } from "@/pages/LibraryPage";
import { ReviewPage } from "@/pages/review/ReviewPage";
import { VideosPage } from "@/pages/VideosPage";
import type {
  AppConfig,
  AssetCatalog,
  JobInfo,
  MaterialsBundle,
  Project,
  ProjectSummary,
  VoiceInfo,
} from "@/types";

export default function App() {
  const [mode, setMode] = useState<WorkspaceMode>(() => {
    const saved = localStorage.getItem("uiMode") as WorkspaceMode | null;
    return saved === "affiliate" ? "affiliate" : "threads";
  });
  const [tab, setTab] = useState<AppTab>(() => {
    const saved = localStorage.getItem("uiTab") as AppTab | null;
    return saved || "library";
  });
  const [dark, setDark] = useState(() => localStorage.getItem("uiDark") === "1");
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [materials, setMaterials] = useState<MaterialsBundle | null>(null);
  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  const [catalog, setCatalog] = useState<AssetCatalog | null>(null);
  const [jobs, setJobs] = useState<JobInfo[]>([]);
  const [projectsList, setProjectsList] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [catalogInitialSubTab, setCatalogInitialSubTab] = useState<string>("memes");
  const [catalogPromptScope, setCatalogPromptScope] = useState<string>("all");
  const [catalogMountKey, setCatalogMountKey] = useState(0);

  function openPromptLibrary(scope: "threads" | "affiliate" | "all" = "all") {
    setCatalogInitialSubTab("prompts");
    setCatalogPromptScope(scope);
    setCatalogMountKey((k) => k + 1);
    setTab("catalog");
  }

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("uiDark", dark ? "1" : "0");
  }, [dark]);

  useEffect(() => {
    localStorage.setItem("uiMode", mode);
  }, [mode]);

  useEffect(() => {
    localStorage.setItem("uiTab", tab);
  }, [tab]);

  const prevJobStatusRef = useRef<Map<number, string>>(new Map());

  const refreshProjects = useCallback(async () => {
    try {
      setProjectsList(await api.getProjects());
    } catch {
      // ignore
    }
  }, []);

  const refreshMaterialsAndCatalog = useCallback(async () => {
    try {
      const [cat, mats] = await Promise.all([api.getCatalog(), api.getMaterials()]);
      setCatalog(cat);
      setMaterials(mats);
    } catch {
      // ignore
    }
  }, []);

  const refreshJobs = useCallback(async () => {
    try {
      const list = await api.getJobs();
      setJobs(list);
      for (const j of list) {
        const prev = prevJobStatusRef.current.get(j.id);
        prevJobStatusRef.current.set(j.id, j.status);
        if (prev && (prev === "running" || prev === "queued")) {
          if (j.status === "done") {
            if (j.kind === "crawl") {
              toast.success(`Hoàn tất: ${j.title}`, {
                action: {
                  label: "Mở Kho bài",
                  onClick: () => {
                    setMode("threads");
                    setTab("library");
                  },
                },
              });
            } else if (j.kind === "render" || j.queue_name === "render" || j.kind.endsWith("_render")) {
              refreshProjects();
              toast.success(`Xuất video xong: ${j.title}`, {
                action: {
                  label: "Xem Video",
                  onClick: () => {
                    setMode("threads");
                    setTab("videos");
                  },
                },
              });
            } else if (j.kind === "assets") {
              refreshMaterialsAndCatalog();
              toast.success(`Crawl tài nguyên xong: ${j.title}`, {
                action: {
                  label: "Mở Tài nguyên",
                  onClick: () => setTab("catalog"),
                },
              });
            }
          } else if (j.status === "failed" || j.status === "error") {
            toast.error(`Lỗi: ${j.title} — ${j.error || "Xem chi tiết ở Tác vụ"}`);
          }
        }
      }
    } catch {
      // ignore
    }
  }, [refreshMaterialsAndCatalog, refreshProjects]);

  useEffect(() => {
    Promise.all([
      api.getConfig().then(setConfig),
      api.getMaterials().then(setMaterials),
      api.getVoices().then(setVoices),
      api.getCatalog().then(setCatalog),
      refreshJobs(),
      refreshProjects(),
    ]).catch(() => {});

    const savedProjId = localStorage.getItem("activeProjectId");
    if (savedProjId) {
      api
        .getProject(savedProjId)
        .then((p) => {
          p.id = savedProjId;
          setProject(p);
        })
        .catch(() => localStorage.removeItem("activeProjectId"));
    }
  }, [refreshJobs, refreshProjects]);

  useEffect(() => {
    if (project?.id) localStorage.setItem("activeProjectId", project.id);
    else localStorage.removeItem("activeProjectId");
  }, [project]);

  useEffect(() => {
    const hasActive = jobs.some((j) => j.status === "running" || j.status === "queued");
    const timer = setInterval(refreshJobs, hasActive ? 1200 : 5000);
    return () => clearInterval(timer);
  }, [jobs, refreshJobs]);

  function handleModeChange(nextMode: WorkspaceMode) {
    setMode(nextMode);
    if (nextMode === "affiliate" && tab !== "catalog") setTab("affiliate");
    if (nextMode === "threads" && tab === "affiliate") setTab("library");
  }

  async function handleManualCreate(items: { code: string; reply_codes: string[] }[]) {
    if (!items.length || !materials) return;
    const codes = items.map((i) => i.code);
    try {
      const segs = await api.buildScript(items, 5, true);
      const bg = materials.backgrounds[Math.floor(Math.random() * materials.backgrounds.length)];
      const bgStart = bg ? Math.round(Math.random() * Math.max(0, bg.duration - 60) * 10) / 10 : 0;
      const music = materials.music[0];
      const draft: Project = {
        id: Date.now().toString(36) + Math.random().toString(16).slice(2, 8),
        name: segs[0]?.display_text.slice(0, 40) || "Video mới",
        post_codes: codes,
        segments: segs,
        texts: [],
        memes: [],
        sfx: [],
        music: music ? [{ id: "m1", path: music.path, start: 0, end: null, volume: 0.4 }] : [],
        background: bg ? { path: bg.path, start: bgStart } : { path: "", start: 0 },
        voice: config?.default_voice || catalog?.voices.narrator?.voice_id || voices[0]?.id || "",
        precision: "fp32",
        speed: 1.1,
        gap: 0.3,
        silent: 2.5,
        theme: config?.default_theme || "light",
        auto_ducking: config?.auto_ducking ?? true,
        anti_dup: {
          enabled: config?.anti_dup_enabled ?? true,
          allow_hflip: config?.anti_dup_hflip ?? false,
        },
        lock_meme_duration: true,
        wait_for_memes: true,
        hide_card_during_meme: false,
        mute_meme_audio_during_tts: true,
      };
      await api.saveProject(draft.id, draft);
      setProject(draft);
      refreshProjects();
      setMode("threads");
      setTab("editor");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-screen bg-background text-foreground">
        <Topbar
          mode={mode}
          onModeChange={handleModeChange}
          activeTab={tab}
          onTabChange={setTab}
          hasActiveProject={!!project}
          jobs={jobs}
          onRefreshJobs={refreshJobs}
          config={config}
          onConfigSaved={setConfig}
          voices={voices}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
        />

        <main className="mx-auto max-w-[1440px] p-4">
          {tab === "crawl" && <CrawlPage onCrawlStarted={refreshJobs} />}
          {tab === "library" && (
            <LibraryPage
              projectsList={projectsList}
              onAiCreated={(p) => {
                setProject(p);
                refreshProjects();
                setTab("review");
              }}
              onOpenDraft={async (id) => {
                try {
                  const p = await api.getProject(id);
                  p.id = id;
                  setProject(p);
                  setTab("review");
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
              onManualCreate={handleManualCreate}
              onOpenPromptLibrary={() => openPromptLibrary("threads")}
            />
          )}
          {tab === "review" && (
            <ReviewPage
              project={project}
              onProjectChange={setProject}
              projectsList={projectsList}
              onRefreshProjects={refreshProjects}
              catalog={catalog}
              materials={materials}
              voices={voices}
              onOpenTimeline={() => setTab("editor")}
              onGotoLibrary={() => setTab("library")}
              onRenderStarted={() => refreshJobs()}
              onOpenPromptLibrary={() => openPromptLibrary("threads")}
            />
          )}
          {tab === "editor" && (
            <EditorPage
              project={project}
              onProjectChange={setProject}
              materials={materials}
              voices={voices}
              defaultWatermark={config?.watermark_text || ""}
              onRenderStarted={() => refreshJobs()}
              onBackToReview={() => setTab("review")}
            />
          )}
          {tab === "affiliate" && (
            <AffiliatePage
              voices={voices}
              defaultVoice={config?.default_voice || config?.resolved_default_voice || voices[0]?.id || ""}
              defaultWatermark={config?.watermark_text || ""}
              music={materials?.music || []}
              sfxAssets={catalog?.sfx || []}
              onRenderStarted={() => refreshJobs()}
              onOpenPromptLibrary={() => openPromptLibrary("affiliate")}
            />
          )}
          {tab === "catalog" && (
            <AssetsCatalogPage
              key={catalogMountKey}
              catalog={catalog}
              materials={materials}
              onCatalogUpdated={setCatalog}
              onRefreshAssets={refreshMaterialsAndCatalog}
              voices={voices}
              onCrawlStarted={refreshJobs}
              initialSubTab={catalogInitialSubTab}
              defaultPromptScope={catalogPromptScope}
            />
          )}
          {tab === "videos" && <VideosPage />}
        </main>
        <Toaster richColors position="bottom-right" />
      </div>
    </TooltipProvider>
  );
}
