import { app, BrowserWindow, dialog, shell } from "electron";
import express from "express";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { findNewerGitHubRelease, type GitHubRelease } from "./desktop-release-updates";

let mainWindow: BrowserWindow | null = null;
let server: Server | null = null;
let closeDatabase: (() => void) | null = null;

const githubRepositoryPath = "/makgan21/WerkParts-Collision-Manager/releases/";

function isTrustedReleaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname === "github.com" &&
      url.pathname.startsWith(githubRepositoryPath)
    );
  } catch {
    return false;
  }
}

function findPortableAsset(release: GitHubRelease) {
  const executableAssets = release.assets.filter(
    (asset) =>
      /\.exe$/i.test(asset.name) &&
      !/(setup|installer|nsis)/i.test(asset.name),
  );
  return (
    executableAssets.find((asset) => /hardware[ ._-]*pit/i.test(asset.name)) ??
    executableAssets.find((asset) => /portable/i.test(asset.name)) ??
    executableAssets[0]
  );
}

async function checkForReleaseUpdate(window: BrowserWindow): Promise<void> {
  if (!app.isPackaged || window.isDestroyed()) return;

  const currentVersion = app.getVersion();
  const release = await findNewerGitHubRelease(currentVersion);
  if (!release || window.isDestroyed()) return;

  const asset = findPortableAsset(release);
  const downloadUrl = asset?.browserDownloadUrl ?? release.htmlUrl;
  if (!isTrustedReleaseUrl(downloadUrl)) return;

  const details = asset
    ? `Release version: ${release.tagName}\nInstalled version: ${currentVersion}\nFile: ${asset.name}\nSize: ${(asset.size / 1024 / 1024).toFixed(1)} MB`
    : `Release version: ${release.tagName}\nInstalled version: ${currentVersion}\nOpen the GitHub release page to choose a download.`;
  const { response } = await dialog.showMessageBox(window, {
    type: "info",
    title: "Hardware Pit update available",
    message: `${release.name} is available.`,
    detail: details,
    buttons: [asset ? "Download update" : "View release", "Not now"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });

  if (response === 0) {
    await shell.openExternal(downloadUrl);
  }
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    try {
      process.env.NODE_ENV = "production";
      const portableDirectory = process.env.PORTABLE_EXECUTABLE_DIR;
      const databaseDirectory = portableDirectory
        ? path.join(portableDirectory, "WerkPartsData")
        : app.getPath("userData");
      const databasePath = path.join(databaseDirectory, "werkparts.sqlite");
      mkdirSync(path.dirname(databasePath), { recursive: true });

      if (!existsSync(databasePath)) {
        const catalogSeedPath = app.isPackaged
          ? path.join(process.resourcesPath, "catalog-seed.sqlite")
          : path.resolve(app.getAppPath(), "desktop", "catalog-seed.sqlite");

        if (!existsSync(catalogSeedPath)) {
          throw new Error("The installer is missing its parts catalog database.");
        }
        copyFileSync(catalogSeedPath, databasePath);
      }

      // Set the per-shop database location before importing the API or database.
      process.env.WERKPARTS_DB_PATH = databasePath;
      const [{ default: apiApp }, databaseModule] = await Promise.all([
        import("./app"),
        import("@workspace/db"),
      ]);
      closeDatabase = databaseModule.closeDatabase;

      const publicDirectory = path.join(app.getAppPath(), "dist", "public");
      apiApp.use(express.static(publicDirectory, { index: false }));
      apiApp.get("/{*splat}", (req, res) => {
        if (req.path === "/api" || req.path.startsWith("/api/")) {
          res.status(404).json({ error: "Not found" });
          return;
        }
        res.sendFile(path.join(publicDirectory, "index.html"));
      });

      server = await new Promise<Server>((resolve, reject) => {
        const listeningServer = apiApp.listen(0, "127.0.0.1", () => resolve(listeningServer));
        listeningServer.once("error", reject);
      });
      const address = server.address() as AddressInfo;
      const appUrl = `http://127.0.0.1:${address.port}`;

      const window = new BrowserWindow({
        title: "Hardware Pit",
        icon: path.join(app.getAppPath(), "dist", "public", "hardware-pit-icon.png"),
        width: 1440,
        height: 960,
        minWidth: 980,
        minHeight: 680,
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      mainWindow = window;

      window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      window.webContents.on("will-navigate", (event, targetUrl) => {
        if (!targetUrl.startsWith(appUrl)) event.preventDefault();
      });
      window.once("ready-to-show", () => window.show());
      window.on("closed", () => {
        mainWindow = null;
      });
      await window.loadURL(appUrl);
      void checkForReleaseUpdate(window).catch(() => {
        // A failed online check must never prevent the local app from opening.
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown startup error";
      dialog.showErrorBox("Hardware Pit could not start", message);
      app.quit();
    }
  });

  app.on("before-quit", () => {
    server?.close();
    closeDatabase?.();
  });

  app.on("window-all-closed", () => {
    app.quit();
  });
}
