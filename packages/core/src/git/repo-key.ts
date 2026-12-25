/**
 * The same key for every link to a repo: `git@github.com:Acme/Shop.git` and
 * `https://user:token@github.com/acme/shop` both give `github.com/acme/shop`.
 * Returns undefined for a remote that is a local folder.
 */
export function repoKeyFromRemote(remote: string): string | undefined {
  const url = remote.trim();
  const link =
    /^(?!file:)[a-z][a-z0-9+.-]*:\/\/(?:[^/]*@)?(\[[^\]]+\]|[^/:@]+)(?::\d*)?\/+(.+)$/i.exec(url) ??
    /^(?![a-z][a-z0-9+.-]*:\/\/)(?:[^/]*@)?(\[[^\]]+\]|[^/:@]{2,}):(.+)$/i.exec(url);
  if (!link) return undefined;

  const host = link[1]!
    .toLowerCase()
    // SSH over the HTTPS port uses its own host name.
    .replace(/^(?:alt)?ssh\.(?=github\.com$|gitlab\.com$|bitbucket\.org$|dev\.azure\.com$)/, '')
    // The usual ~/.ssh/config alias for a second account: github.com-work.
    .replace(/^(github\.com|gitlab\.com|bitbucket\.org)-.+$/, '$1');
  let path = link[2]!
    .toLowerCase()
    .replace(/[?#].*$/, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/, '');
  if (host === 'dev.azure.com') path = path.replace(/^v3\//, '').replace('/_git/', '/');
  return path ? `${host}/${path}` : undefined;
}
