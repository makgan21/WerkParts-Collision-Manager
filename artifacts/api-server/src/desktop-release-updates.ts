const repository = "makgan21/WerkParts-Collision-Manager";
const releaseListUrl = `https://api.github.com/repos/${repository}/releases?per_page=30`;

export type GitHubReleaseAsset = {
  name: string;
  size: number;
  browserDownloadUrl: string;
};

export type GitHubRelease = {
  tagName: string;
  name: string;
  htmlUrl: string;
  assets: GitHubReleaseAsset[];
};

function parseVersion(value: string): [number, number, number] | null {
  const match = value.trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+][\w.-]+)?$/i);
  if (!match) return null;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

function compareVersions(
  left: [number, number, number],
  right: [number, number, number],
): number {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function parseRelease(value: unknown): GitHubRelease | null {
  if (!value || typeof value !== "object") return null;
  const release = value as Record<string, unknown>;
  if (
    release.draft === true ||
    typeof release.tag_name !== "string" ||
    !parseVersion(release.tag_name) ||
    typeof release.html_url !== "string"
  ) {
    return null;
  }

  const assets = Array.isArray(release.assets)
    ? release.assets.flatMap((asset): GitHubReleaseAsset[] => {
        if (!asset || typeof asset !== "object") return [];
        const parsedAsset = asset as Record<string, unknown>;
        if (
          typeof parsedAsset.name !== "string" ||
          typeof parsedAsset.browser_download_url !== "string" ||
          typeof parsedAsset.size !== "number"
        ) {
          return [];
        }
        return [{
          name: parsedAsset.name,
          size: parsedAsset.size,
          browserDownloadUrl: parsedAsset.browser_download_url,
        }];
      })
    : [];

  return {
    tagName: release.tag_name,
    name: typeof release.name === "string" ? release.name : release.tag_name,
    htmlUrl: release.html_url,
    assets,
  };
}

export async function findNewerGitHubRelease(
  currentVersion: string,
  fetcher: typeof fetch = fetch,
): Promise<GitHubRelease | null> {
  const current = parseVersion(currentVersion);
  if (!current) return null;

  const response = await fetcher(releaseListUrl, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Hardware-Pit-Desktop",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error(`GitHub release check returned HTTP ${response.status}.`);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) return null;

  return payload
    .map(parseRelease)
    .filter((release): release is GitHubRelease => release !== null)
    .map((release) => ({
      release,
      version: parseVersion(release.tagName)!,
    }))
    .filter(({ version }) => compareVersions(version, current) > 0)
    .sort((a, b) => compareVersions(b.version, a.version))[0]?.release ?? null;
}
