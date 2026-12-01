import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import express from "express";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { findNewerGitHubRelease, type GitHubRelease } from "./desktop-release-updates";

let mainWindow: BrowserWindow | null = null;
let server: Server | null = null;
let closeDatabase: (() => void) | null = null;
type AvailableUpdate = {
  releaseName: string;
  releaseVersion: string;
  downloadUrl: string;
  fileName: string | null;
};
let availableUpdate: AvailableUpdate | null | undefined;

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

async function getAvailableUpdate(): Promise<AvailableUpdate | null> {
  if (!app.isPackaged) return null;
  if (availableUpdate !== undefined) return availableUpdate;

  const release = await findNewerGitHubRelease(app.getVersion());
  if (!release) {
    availableUpdate = null;
    return null;
  }

  const asset = findPortableAsset(release);
  const downloadUrl = asset?.browserDownloadUrl ?? release.htmlUrl;
  if (!isTrustedReleaseUrl(downloadUrl)) {
    availableUpdate = null;
    return null;
  }

  availableUpdate = {
    releaseName: release.name,
    releaseVersion: release.tagName,
    downloadUrl,
    fileName: asset?.name ?? null,
  };
  return availableUpdate;
}

ipcMain.handle("hardware-pit:update:available", async () => {
  try {
    return await getAvailableUpdate();
  } catch {
    return null;
  }
});

ipcMain.handle("hardware-pit:update:download", async () => {
  try {
    const update = await getAvailableUpdate();
    if (!update || !isTrustedReleaseUrl(update.downloadUrl)) return false;
    await shell.openExternal(update.downloadUrl);
    return true;
  } catch {
    return false;
  }
});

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
      Menu.setApplicationMenu(null);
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
        autoHideMenuBar: true,
        show: false,
        webPreferences: {
          preload: path.join(__dirname, "preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      mainWindow = window;
      window.removeMenu();

      window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      window.webContents.on("will-navigate", (event, targetUrl) => {
        if (!targetUrl.startsWith(appUrl)) event.preventDefault();
      });
      window.once("ready-to-show", () => window.show());
      window.on("closed", () => {
        mainWindow = null;
      });
      await window.loadURL(appUrl);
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
