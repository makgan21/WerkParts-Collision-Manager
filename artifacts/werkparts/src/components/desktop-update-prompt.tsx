import { useEffect, useState } from "react";
import { Download } from "lucide-react";

type DesktopUpdateInfo = {
  releaseName: string;
  releaseVersion: string;
  fileName: string | null;
};

declare global {
  interface Window {
    hardwarePitDesktop?: {
      getAvailableUpdate: () => Promise<unknown>;
      downloadUpdate: () => Promise<boolean>;
    };
  }
}

function isDesktopUpdateInfo(value: unknown): value is DesktopUpdateInfo {
  if (!value || typeof value !== "object") return false;
  const update = value as Record<string, unknown>;
  return (
    typeof update.releaseName === "string" &&
    typeof update.releaseVersion === "string" &&
    (typeof update.fileName === "string" || update.fileName === null)
  );
}

export function DesktopUpdatePrompt() {
  const [update, setUpdate] = useState<DesktopUpdateInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [openingDownload, setOpeningDownload] = useState(false);
  const [downloadError, setDownloadError] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const desktopBridge = window.hardwarePitDesktop;
    if (!desktopBridge) return;

    void desktopBridge
      .getAvailableUpdate()
      .then((result) => {
        if (isMounted && isDesktopUpdateInfo(result)) setUpdate(result);
      })
      .catch(() => {
        // Update checks are optional; the rest of the app remains usable offline.
      });

    return () => {
      isMounted = false;
    };
  }, []);

  if (!update || dismissed) return null;

  const downloadUpdate = async () => {
    const desktopBridge = window.hardwarePitDesktop;
    if (!desktopBridge) {
      setDownloadError(true);
      return;
    }

    setOpeningDownload(true);
    setDownloadError(false);
    try {
      const opened = await desktopBridge.downloadUpdate();
      if (!opened) setDownloadError(true);
    } catch {
      setDownloadError(true);
    } finally {
      setOpeningDownload(false);
    }
  };

  return (
    <section
      role="status"
      aria-live="polite"
      data-testid="status-update-available"
      className="mb-3 rounded-md border border-sidebar-primary/50 bg-sidebar-accent/60 p-3"
    >
      <p className="text-[10px] font-bold uppercase tracking-wider text-sidebar-primary">
        Update available
      </p>
      <p className="mt-1 truncate text-xs font-semibold" data-testid="text-update-release">
        {update.releaseName || update.releaseVersion}
      </p>
      {update.fileName && (
        <p className="mt-0.5 break-all text-[10px] text-sidebar-foreground/70">
          {update.fileName}
        </p>
      )}
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => void downloadUpdate()}
          disabled={openingDownload}
          aria-label={`${update.fileName ? "Download" : "View"} Hardware Pit ${update.releaseVersion}`}
          data-testid="button-download-update"
          className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-sm bg-sidebar-primary px-2 text-[10px] font-bold uppercase tracking-wide text-sidebar-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        >
          <Download className="h-3 w-3" />
          {openingDownload ? "Opening..." : update.fileName ? "Download" : "View release"}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          data-testid="button-dismiss-update"
          className="h-7 rounded-sm px-1.5 text-[10px] font-semibold text-sidebar-foreground/70 hover:bg-sidebar/50 hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Not now
        </button>
      </div>
      {downloadError && (
        <p
          role="alert"
          data-testid="status-download-error"
          className="mt-2 text-[10px] text-destructive"
        >
          Could not open the download. Try again.
        </p>
      )}
    </section>
  );
}
