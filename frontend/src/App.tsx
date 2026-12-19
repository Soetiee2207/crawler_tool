import { useCallback, useEffect, useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { Topbar, type AppTab } from "@/components/layout/Topbar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { AssetsCatalogPage } from "@/pages/AssetsCatalogPage";
import { AffiliatePage } from "@/pages/affiliate/AffiliatePage";
import { CrawlPage } from "@/pages/CrawlPage";
import { EditorPage } from "@/pages/EditorPage";
import { LibraryPage } from "@/pages/LibraryPage";
import { ReviewPage } from "@/pages/ReviewPage";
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

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("uiDark", dark ? "1" : "0");
  }, [dark]);

  useEffect(() => {
    localStorage.setItem("uiTab", tab);
  }, [tab]);

  const prevDoneAssetsRef = useRef<Set<number>>(new Set());

  const refreshJobs = useCallback(async () => {
    try {
      const list = await api.getJobs();
      setJobs(list);
      const finishedAssets = list.filter((j) => j.kind === "assets" && j.status === "done");
      let hasNew = false;
      for (const j of finishedAssets) {
        if (!prevDoneAssetsRef.current.has(j.id)) {
          prevDoneAssetsRef.current.add(j.id);
          hasNew = true;
        }
      }
      if (hasNew) {
        api.getCatalog().then(setCatalog).catch(() => {});
        api.getMaterials().then(setMaterials).catch(() => {});
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      setProjectsList(await api.getProjects());
    } catch {
      // ignore
    }
  }, []);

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
      api.getProject(savedProjId).then((p) => {
        p.id = savedProjId;
        setProject(p);
      }).catch(() => localStorage.removeItem("activeProjectId"));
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

  async function handleManualCreate(codes: string[]) {
    if (!codes.length || !materials) return;
    try {
      const segs = await api.buildScript(codes.map((c) => ({ code: c, reply_codes: [] })), 5, true);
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
        voice: catalog?.voices.narrator?.voice_id || "Hải Đăng",
        precision: "fp32",
        speed: 1.1,
        gap: 0.30,
        silent: 2.5,
        theme: config?.default_theme || "light",
        auto_ducking: config?.auto_ducking ?? true,
        lock_meme_duration: true,
        wait_for_memes: true,
        hide_card_during_meme: false,
        mute_meme_audio_during_tts: true,
      };
      await api.saveProject(draft.id, draft);
      setProject(draft);
      refreshProjects();
      setTab("editor");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="min-h-screen bg-background text-foreground">
        <Topbar
          activeTab={tab}
          onTabChange={setTab}
          jobs={jobs}
          onRefreshJobs={refreshJobs}
          config={config}
          onConfigSaved={setConfig}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
        />

        <main className="mx-auto max-w-[1440px] p-4">
          {tab === "crawl" && <CrawlPage onCrawlStarted={refreshJobs} />}
          {tab === "library" && (
            <LibraryPage
              onAiCreated={(p) => {
                setProject(p);
                refreshProjects();
                setTab("review");
              }}
              onManualCreate={handleManualCreate}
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
              onRenderStarted={() => {
                refreshJobs();
              }}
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
          {tab === "affiliate" && <AffiliatePage onRenderStarted={() => refreshJobs()} />}
          {tab === "catalog" && (
            <AssetsCatalogPage
              catalog={catalog}
              onCatalogUpdated={setCatalog}
              voices={voices}
              onCrawlStarted={refreshJobs}
            />
          )}
          {tab === "videos" && <VideosPage />}
        </main>
        <Toaster richColors position="bottom-right" />
      </div>
    </TooltipProvider>
  );
}
