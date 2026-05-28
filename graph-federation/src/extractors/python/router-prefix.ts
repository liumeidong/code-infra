/**
 * Resolves FastAPI APIRouter prefix chains (local prefix + include_router mounts).
 */

export function combineRoutePath(...segments: string[]): string {
  const parts = segments
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.replace(/^\/+|\/+$/g, ''));
  if (parts.length === 0) {
    return '/';
  }
  return `/${parts.join('/')}`;
}

type RouterKey = string;

function routerKey(file: string, varName: string): RouterKey {
  return `${file}::${varName}`;
}

const ROUTER_DEF_RE = /(\w+)\s*=\s*APIRouter\s*\(/gi;
const ROUTER_PREFIX_RE = /prefix\s*=\s*['"]([^'"]*)['"]/i;
const IMPORT_ROUTER_AS_RE =
  /from\s+([\w.]+)\s+import\s+router\s+as\s+(\w+)/gi;
// Require `import router` as its own symbol (not `APIRouter`).
const IMPORT_ROUTER_RE = /from\s+([\w.]+)\s+import\s+(?:[\w.]+\s*,\s*)*router\b/gi;
const INCLUDE_ROUTER_RE =
  /(\w+)\.include_router\s*\(\s*(\w+)(?:[^)]*prefix\s*=\s*['"]([^'"]*)['"])?[^)]*\)/gi;

export interface PyFileSlice {
  relPath: string;
  content: string;
}

export interface RouterPrefixIndex {
  /** Full mounted path prefix for routes declared on `routerVar` in `relPath`. */
  resolve(relPath: string, routerVar: string): string;
}

function moduleToFileCandidates(module: string): string[] {
  const dotted = module.replace(/\./g, '/');
  const segments = dotted.split('/');
  const candidates = new Set<string>([
    `${dotted}.py`,
    `${dotted}/__init__.py`,
    `src/${dotted}.py`,
    `src/${dotted}/__init__.py`,
    `src/backend/${dotted}.py`,
    `src/backend/${dotted}/__init__.py`,
  ]);
  // Match when extract root is a package subtree (e.g. .../bisheng/api/v1/agent_kb.py).
  for (let i = 1; i < segments.length; i++) {
    const suffix = segments.slice(i).join('/');
    // Avoid mapping deep modules (e.g. bisheng.chat_session.api.router) onto a root router.py.
    if (suffix === 'router.py' && segments.length >= 3) {
      continue;
    }
    candidates.add(`${suffix}.py`);
    candidates.add(`${suffix}/__init__.py`);
  }
  return [...candidates].sort((a, b) => b.length - a.length);
}

function moduleInitCandidates(module: string): string[] {
  return moduleToFileCandidates(module).flatMap((candidate) => {
    if (candidate.endsWith('__init__.py')) {
      return [candidate];
    }
    return [candidate.replace(/\.py$/, '/__init__.py'), `${candidate}/__init__.py`];
  });
}

function splitImportNames(raw: string): string[] {
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== '\\')
    .map((part) => {
      const asSplit = part.split(/\s+as\s+/);
      return (asSplit[1] ?? asSplit[0]).trim();
    });
}

function findRouterDefFile(
  filesByPath: Map<string, string>,
  module: string,
): { file: string; varName: string } | undefined {
  for (const candidate of moduleToFileCandidates(module)) {
    const content = filesByPath.get(candidate);
    if (!content) {
      continue;
    }
    ROUTER_DEF_RE.lastIndex = 0;
    if (ROUTER_DEF_RE.test(content)) {
      return { file: candidate, varName: 'router' };
    }
  }
  return undefined;
}

function parseLocalRouterPrefixes(content: string): Map<string, string> {
  const local = new Map<string, string>();
  const lines = content.split(/\r?\n/);

  for (const line of lines) {
    ROUTER_DEF_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ROUTER_DEF_RE.exec(line)) !== null) {
      const varName = match[1];
      const prefixMatch = ROUTER_PREFIX_RE.exec(line);
      local.set(varName, prefixMatch?.[1] ?? '');
    }
  }

  return local;
}

function resolveRouterFromPackage(
  packageModule: string,
  exportName: string,
  filesByPath: Map<string, string>,
): { file: string; varName: string } | undefined {
  for (const initPath of moduleInitCandidates(packageModule)) {
    const initContent = filesByPath.get(initPath);
    if (!initContent) {
      continue;
    }

    const absoluteRe = new RegExp(
      `from\\s+([\\w.]+)\\s+import\\s+router\\s+as\\s+${exportName}\\b`,
    );
    const absoluteMatch = absoluteRe.exec(initContent);
    if (absoluteMatch) {
      const def = findRouterDefFile(filesByPath, absoluteMatch[1]);
      if (def) {
        return def;
      }
    }

    const relativeRe = new RegExp(
      `from\\s+\\.([\\w.]+)\\s+import\\s+router\\s+as\\s+${exportName}\\b`,
    );
    const relativeMatch = relativeRe.exec(initContent);
    if (relativeMatch) {
      const childModule = `${packageModule}.${relativeMatch[1].replace(/^\./, '')}`;
      const def = findRouterDefFile(filesByPath, childModule);
      if (def) {
        return def;
      }
    }
  }

  return undefined;
}

function parsePackageImports(content: string): Array<{ module: string; names: string[] }> {
  const imports: Array<{ module: string; names: string[] }> = [];

  const parenRe = /from\s+([\w.]+)\s+import\s*\(([^)]*)\)/gs;
  let parenMatch: RegExpExecArray | null;
  while ((parenMatch = parenRe.exec(content)) !== null) {
    imports.push({
      module: parenMatch[1],
      names: splitImportNames(parenMatch[2]),
    });
  }

  const inlineRe = /from\s+([\w.]+)\s+import\s+([^#(\n]+)/g;
  let inlineMatch: RegExpExecArray | null;
  while ((inlineMatch = inlineRe.exec(content)) !== null) {
    if (inlineMatch[0].includes('(')) {
      continue;
    }
    const names = splitImportNames(inlineMatch[2]).filter((name) => name !== 'router');
    if (names.length > 0) {
      imports.push({ module: inlineMatch[1], names });
    }
  }

  return imports;
}

function parseImportAliases(
  content: string,
  filesByPath: Map<string, string>,
): Map<string, { file: string; varName: string }> {
  const aliases = new Map<string, { file: string; varName: string }>();

  IMPORT_ROUTER_AS_RE.lastIndex = 0;
  let asMatch: RegExpExecArray | null;
  while ((asMatch = IMPORT_ROUTER_AS_RE.exec(content)) !== null) {
    const def = findRouterDefFile(filesByPath, asMatch[1]);
    if (def) {
      aliases.set(asMatch[2], def);
    }
  }

  IMPORT_ROUTER_RE.lastIndex = 0;
  let directMatch: RegExpExecArray | null;
  while ((directMatch = IMPORT_ROUTER_RE.exec(content)) !== null) {
    const def = findRouterDefFile(filesByPath, directMatch[1]);
    if (def && !aliases.has('router')) {
      aliases.set('router', def);
    }
  }

  for (const { module, names } of parsePackageImports(content)) {
    for (const name of names) {
      if (aliases.has(name)) {
        continue;
      }
      const def = resolveRouterFromPackage(module, name, filesByPath);
      if (def) {
        aliases.set(name, def);
      }
    }
  }

  return aliases;
}

function resolveRouterRef(
  childRef: string,
  relPath: string,
  content: string,
  filesByPath: Map<string, string>,
  localPrefixes: Map<RouterKey, string>,
): RouterKey | undefined {
  const imported = parseImportAliases(content, filesByPath).get(childRef);
  if (imported) {
    return routerKey(imported.file, imported.varName);
  }

  const localKey = routerKey(relPath, childRef);
  if (localPrefixes.has(localKey)) {
    return localKey;
  }

  return undefined;
}

function parseIncludeMounts(
  content: string,
): Array<{ parentVar: string; childRef: string; mountPrefix?: string }> {
  const mounts: Array<{ parentVar: string; childRef: string; mountPrefix?: string }> = [];

  INCLUDE_ROUTER_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INCLUDE_ROUTER_RE.exec(content)) !== null) {
    mounts.push({
      parentVar: match[1],
      childRef: match[2],
      mountPrefix: match[3],
    });
  }

  return mounts;
}

export function buildRouterPrefixIndex(files: PyFileSlice[]): RouterPrefixIndex {
  const filesByPath = new Map(files.map((f) => [f.relPath, f.content]));
  const localPrefixes = new Map<RouterKey, string>();
  const resolved = new Map<RouterKey, string>();

  for (const { relPath, content } of files) {
    for (const [varName, prefix] of parseLocalRouterPrefixes(content)) {
      localPrefixes.set(routerKey(relPath, varName), prefix);
    }
  }

  function mountedPrefix(key: RouterKey): string {
    return resolved.get(key) ?? localPrefixes.get(key) ?? '';
  }

  function applyMountsPass(): boolean {
    let changed = false;
    for (const { relPath, content } of files) {
      const mounts = parseIncludeMounts(content);
      if (mounts.length === 0) {
        continue;
      }

      for (const { parentVar, childRef, mountPrefix } of mounts) {
        const parentKey = routerKey(relPath, parentVar);
        const childKey = resolveRouterRef(childRef, relPath, content, filesByPath, localPrefixes);
        if (!childKey || childKey === parentKey) {
          continue;
        }

        const parentMounted = mountedPrefix(parentKey);
        const childLocal = localPrefixes.get(childKey) ?? '';
        const next = combineRoutePath(parentMounted, mountPrefix ?? childLocal);
        if (resolved.get(childKey) !== next) {
          resolved.set(childKey, next);
          changed = true;
        }
      }
    }
    return changed;
  }

  for (const [key, prefix] of localPrefixes) {
    resolved.set(key, prefix);
  }

  // Two passes: aggregator mounts (api/router.py) then nested include_router in submodules.
  applyMountsPass();
  applyMountsPass();

  for (const [key, prefix] of localPrefixes) {
    if (!resolved.has(key)) {
      resolved.set(key, prefix);
    }
  }

  return {
    resolve(relPath: string, routerVar: string): string {
      return resolved.get(routerKey(relPath, routerVar)) ?? '';
    },
  };
}
