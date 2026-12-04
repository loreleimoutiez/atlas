const ignored = /(^|\/)(?:\.[^/]+|node_modules|vendor|dist|build|target|coverage|__pycache__)(\/|$)/;
const supported = /(?:^|\/)(?:package\.json|composer\.json|Cargo\.toml|build\.zig\.zon|pyproject\.toml|go\.mod|README(?:\.[\w-]+)?|[^/]+\.md)$/i;
const maxBytes = 160_000;

const technologyByExtension = {
  go:'Go', rs:'Rust', zig:'Zig', js:'JavaScript', mjs:'JavaScript', ts:'TypeScript', tsx:'TypeScript',
  py:'Python', php:'PHP', pl:'Prolog', java:'Java', rb:'Ruby', cs:'C#', sh:'Shell', swift:'Swift'
};
const technologyByManifest = {
  'go.mod':'Go','Cargo.toml':'Rust','build.zig.zon':'Zig','package.json':'JavaScript',
  'pyproject.toml':'Python','composer.json':'PHP','pom.xml':'Java','Gemfile':'Ruby'
};
const configurationFile = /^(?:(?:docker-)?compose(?:\.[\w-]+)?|openapi|asyncapi|mcp)\.(?:ya?ml|json)$|^Dockerfile$/i;
const knowledgeTechnologies = /\b(TypeScript|JavaScript|Python|Rust|Zig|Prolog|SQLite|PostgreSQL|Redis|Docker|Kubernetes|Mermaid|MCP|gRPC|OpenAPI|HTTP|JSON-RPC|Go)\b/i;

function knowledgeFile(path) {
  const name = path.split('/').at(-1);
  return Object.hasOwn(technologyByExtension,name.split('.').at(-1)) || configurationFile.test(name);
}

function addKnowledge(knowledge, technology, label, source) {
  if (!Object.hasOwn(knowledge,technology)) knowledge[technology] = [];
  const concepts = knowledge[technology];
  const concept = concepts.find(item => item.label.toLowerCase() === label.toLowerCase());
  if (concept) {
    if (concept.sources.length < 5 && !concept.sources.some(item => item.path === source.path)) concept.sources.push(source);
  } else if (concepts.length < 36) concepts.push({label,sources:[source]});
}

function indexKnowledge(knowledge,path,source) {
  const name = path.split('/').at(-1);
  const manifest = Object.hasOwn(technologyByManifest,name) ? technologyByManifest[name] : null;
  if (manifest) {
    addKnowledge(knowledge,manifest,'Project manifest',{path,note:'Declares this project’s package or module configuration.'});
    return;
  }
  const lines = source.split(/\r?\n/);
  if (/\.md$/i.test(name) || /^README$/i.test(name)) {
    let count = 0;
    for (const [index,line] of lines.entries()) {
      const match = line.match(/^#{1,4}\s+(.{3,90}?)\s*$/);
      if (!match || /^(?:contents|license|contributing|install(?:ation)?|overview|usage)$/i.test(match[1])) continue;
      const paragraph = lines.slice(index+1,index+9).find(next => /^[\p{L}\p{N}]/u.test(next));
      if (!paragraph) continue;
      const mention = [match[1],paragraph].flatMap(value => value.match(knowledgeTechnologies) ?? [])
        .find(value => value.toLowerCase() !== 'go' || value === 'Go');
      const tech = mention ?? 'Documentation';
      addKnowledge(knowledge,tech,match[1],{path:path+':'+(index+1),note:paragraph.slice(0,320)});
      if (++count === 10) break;
    }
    return;
  }
  const tech = configurationFile.test(name) ? (name === 'Dockerfile' || name.includes('compose') ? 'Docker' : 'Configuration') : technologyByExtension[name.split('.').at(-1)];
  if (tech) addKnowledge(knowledge,tech,name,{path,note:'Source or configuration file.'});
  if (!tech) return;
  let found = 0;
  for (const [index,line] of lines.entries()) {
    const declaration = line.match(/^\s*(?:(?:export|pub|public|async|unsafe|static|abstract)\s+)*(?:(?:fn|func|def|function|class|interface|struct|trait|enum|type|module)\s+)([\w$]+)/);
    const predicate = tech === 'Prolog' && line.match(/^([a-z][\w]*)\([^)]*\)\s*(?::-|\.)/);
    const label = declaration?.[1] || predicate?.[1];
    if (!label) continue;
    const comment = lines[index-1]?.match(/^\s*(?:\/\/+|#|%)\s*(.+)$/)?.[1];
    addKnowledge(knowledge,tech,label,{path:path+':'+(index+1),note:comment?.slice(0,240) ?? 'Declared in source code.', code:line.trim().slice(0,260)});
    if (++found === 7) break;
  }
}

function repository(value) {
  const match = value.match(/^https?:\/\/((?:github|gitlab)\.com\/[\w.-]+\/[\w.-]+)/i);
  return match?.[1].replace(/\.git$/i,'').toLowerCase();
}

export function eligible(path, size) {
  return size <= maxBytes && !ignored.test(path) && (supported.test(path) || knowledgeFile(path));
}

const manifestNames = new Set([
  'package.json','composer.json','Cargo.toml','build.zig.zon','pyproject.toml','go.mod',
  'pom.xml','build.gradle','build.gradle.kts','settings.gradle','settings.gradle.kts',
  'mix.exs','Gemfile','pubspec.yaml','Package.swift','deno.json','deno.jsonc'
]);

function parent(path) {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

function inside(path, root) {
  return !root || path === root || path.startsWith(root+'/');
}

export function discoverProjects(group) {
  const markers = new Map();
  for (const {path} of group.files) {
    const git = path === '.git' || path.endsWith('/.git') || path.endsWith('/.git/HEAD') || path === '.git/HEAD';
    const directory = git && path.endsWith('/HEAD') ? parent(parent(path)) : parent(path);
    if (ignored.test(directory)) continue;
    const filename = path.split('/').at(-1);
    if (git || manifestNames.has(filename) || /\.(?:csproj|fsproj|sln)$/.test(filename)) {
      if (git || !markers.has(directory)) markers.set(directory,git ? (path.endsWith('/HEAD') ? 'git' : 'gitfile') : 'manifest');
    }
  }

  const roots = [];
  for (const [path,kind] of [...markers].sort(([a],[b]) => a.length-b.length || a.localeCompare(b))) {
    if (kind === 'git' || !roots.some(root => inside(path,root.path))) roots.push({path,kind:kind === 'gitfile' ? 'git' : kind});
  }
  if (!roots.length) roots.push({path:'',kind:'folder'});

  const deepestFirst = [...roots].sort((a,b) => b.path.length-a.path.length);
  const projects = new Map(roots.map(({path,kind}) => [path,{
    name:path ? path.split('/').at(-1) : group.name,
    location:path ? group.name+'/'+path : group.name,
    kind,
    files:[]
  }]));
  for (const {path,file} of group.files) {
    if (!file || !eligible(path,file.size)) continue;
    const owner = deepestFirst.find(root => inside(path,root.path));
    if (owner) projects.get(owner.path).files.push({path:owner.path ? path.slice(owner.path.length+1) : path,file});
  }
  return [...projects.values()];
}

export async function inspect(name, files) {
  const project = {name, files: 0, ids: [], dependencies: [], references: [], summaries: [], roots: [], journeys: [], knowledge: Object.create(null)};
  const candidates = files.filter(({path, file}) => eligible(path, file.size))
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path));
  const inspected = [...candidates.filter(({path}) => supported.test(path)).slice(0,180),
    ...candidates.filter(({path}) => !supported.test(path)).slice(0,65)];
  for (const {path, file} of inspected) {
    const source = await file.text().catch(() => null);
    if (source === null) continue;
    project.files += 1;
    indexKnowledge(project.knowledge,path,source);
    if (!supported.test(path)) continue;
    const manifest = path.split('/').at(-1);
    const add = id => { if (typeof id === 'string' && id.trim()) project.ids.push(id.trim()); };
    const dep = (id, value) => {
      project.dependencies.push({id, path});
      if (typeof value === 'string' && /^(?:file|link|workspace):/.test(value) && /\.\.?\//.test(value)) {
        project.references.push({kind:'local', target:value.replace(/^[^:]+:/, ''), path});
      }
    };
    if (manifest === 'package.json' || manifest === 'composer.json') {
      let data;
      try { data = JSON.parse(source); } catch { continue; }
      if (!data || typeof data !== 'object') continue;
      add(data.name);
      for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'require', 'require-dev']) {
        for (const [id, value] of Object.entries(data[field] ?? {})) dep(id, value);
      }
    } else if (manifest === 'go.mod') {
      add(source.match(/^module\s+([^\s]+)/m)?.[1]);
      let inRequire = false;
      for (const line of source.split('\n')) {
        const single = line.match(/^require\s+(\S+)\s+v[\w.+-]+/);
        if (single) dep(single[1]);
        if (/^require\s*\(/.test(line)) inRequire = true;
        if (/^\s*\)/.test(line)) inRequire = false;
        const entry = inRequire && line.match(/^\s+(\S+)\s+v[\w.+-]+/);
        if (entry) dep(entry[1]);
        const replacement = line.match(/^\s*(?:replace\s+)?(\S+)(?:\s+v\S+)?\s+=>\s+(\.\.?\/\S+)/);
        if (replacement) project.references.push({kind:'local', target:replacement[2], path});
      }
    } else if (manifest === 'build.zig.zon') {
      add(source.match(/\.name\s*=\s*(?:\.([\w-]+)|"([^"]+)")/)?.slice(1).find(Boolean));
      for (const match of source.matchAll(/\.path\s*=\s*"([^"]+)"/g)) {
        project.references.push({kind:'local', target:match[1], path});
      }
      for (const match of source.matchAll(/\.url\s*=\s*"(?:git\+)?https:\/\/((?:github|gitlab)\.com\/[^/#"]+\/[^/#"]+)/g)) {
        dep(match[1].replace(/\.git$/, ''));
      }
    } else if (manifest.endsWith('.toml')) {
      const blocks = source.split(/^\s*\[([^\]\n]+)\]\s*$/m);
      for (let index = 1; index < blocks.length; index += 2) {
        const section = blocks[index];
        const body = blocks[index + 1];
        if (section === 'package' || section === 'project') add(body.match(/^\s*name\s*=\s*["']([^"']+)/m)?.[1]);
        if (/^(?:(?:target\..+|workspace)\.)?(?:dev-|build-)?dependencies$/.test(section)) {
          for (const match of body.matchAll(/^\s*([\w-]+)\s*=\s*(.*)$/gm)) {
            const local = match[2].match(/\bpath\s*=\s*["']([^"']+)/)?.[1];
            dep(match[2].match(/\bpackage\s*=\s*["']([^"']+)/)?.[1] ?? match[1], local && 'file:' + local);
          }
        }
        if (section === 'project' || section === 'project.optional-dependencies') {
          const values = section === 'project' ? body.match(/^\s*dependencies\s*=\s*\[([\s\S]*?)^\s*\]/m)?.[1] ?? body.match(/^\s*dependencies\s*=\s*\[(.*)\]/m)?.[1] : body;
          for (const match of (values ?? '').matchAll(/(?:^|[\s,\[])(["'])([\w.-]+)/g)) dep(match[2]);
        }
      }
    } else {
      const title = source.match(/^#\s+(.+)/m)?.[1];
      if (title && /^README/i.test(manifest) && project.summaries.length < 3) project.summaries.push({path, title:title.slice(0, 160)});
      if (path === manifest && /^README/i.test(manifest)) {
        for (const clone of source.matchAll(/git clone[^\n]*? (https?:\/\/[^\s)]+)/g)) {
          const identity = repository(clone[1]);
          if (identity?.split('/').at(-1) === name.toLowerCase()) add(identity);
        }
      }
      for (const diagram of source.matchAll(/^```mermaid[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gm)) {
        const labels = new Map();
        const lines = diagram[1].split(/\r?\n/);
        const firstLine = source.slice(0,diagram.index).split('\n').length+1;
        const heading = [...source.slice(0,diagram.index).matchAll(/^#{1,6}[ \t]+(.+)$/gm)].at(-1)?.[1].trim();
        const sequence = lines.some(line => /^\s*sequenceDiagram\s*$/.test(line));
        for (const line of lines) {
          const participant = line.match(/^\s*(?:participant|actor)\s+([\w.-]+)(?:\s+as\s+(.+))?\s*$/);
          if (participant) labels.set(participant[1],participant[2]?.trim() ?? participant[1]);
          for (const node of line.matchAll(/([\w-]+)\["?([^"\]\n]+)"?\]/g)) labels.set(node[1],node[2].trim());
        }
        let current = [];
        const flush = () => {
          if (!current.length || project.journeys.length >= 30) return;
          const title = heading ?? current[0][0]+' → '+current.at(-1)[1];
          project.journeys.push({title:title.slice(0,100),source:path,steps:current});
          current = [];
        };
        for (const [lineIndex,line] of lines.entries()) {
          if (sequence && /^\s*(?:alt|else|opt|par|and|break|critical|loop|end)\b/.test(line)) flush();
          const arrow = sequence
            ? line.match(/^\s*([\w.-]+)\s*(?:--?>>?|--?\)|--?x)[+-]?\s*([\w.-]+)\s*:\s*(.+)$/)
            : line.match(/^\s*([\w-]+)(?:\[[^\]\n]+\])?\s*-->\|([^|\n]+)\|\s*([\w-]+)(?:\[[^\]\n]+\])?\s*$/);
          if (!arrow) continue;
          const from = (labels.get(arrow[1]) ?? arrow[1]).slice(0,100);
          const targetId = arrow[sequence ? 2 : 3];
          const target = (labels.get(targetId) ?? targetId).slice(0,100);
          const payload = arrow[sequence ? 3 : 2].trim().slice(0,180);
          if (!payload) continue;
          if (!sequence && current.length && current.at(-1)[1] !== from) flush();
          if (current.length < 24) current.push([from,target,payload,'',path+':'+(firstLine+lineIndex),line.trim()]);
          if (project.references.length < 1000) project.references.push({kind:'flow',from,target,label:payload,path});
        }
        flush();
      }
      const urls = [...source.matchAll(/https?:\/\/(?:github|gitlab)\.com\/[\w.-]+\/[\w.-]+/gi)].map(match => repository(match[0]));
      const localLinks = [...source.matchAll(/\[[^\]\n]*\]\(<?(\.\.?\/[^\s)>]+)>?/g)].map(match => match[1].split(/[?#]/)[0].slice(0,350));
      for (const target of new Set([...localLinks,...urls.filter(Boolean).map(url => 'https://' + url)])) {
        if (project.references.length >= 1000) break;
        project.references.push({kind:'doc', target, path});
      }
    }
  }
  project.ids = [...new Set(project.ids)];
  project.roots = candidates.filter(({path}) => /(?:^|\/)(?:package\.json|composer\.json|Cargo\.toml|build\.zig\.zon|pyproject\.toml|go\.mod)$/.test(path)).map(({path}) => path.split('/').slice(0,-1).join('/'));
  return project;
}

function relativeTarget(project, source, target) {
  const parts = [...(project.location ?? project.name).split('/'), ...source.split('/').slice(0,-1)];
  for (const part of target.split(/[?#]/)[0].split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts;
}

export function connections(projects) {
  const edges = new Map();
  const providers = new Map();
  for (const project of projects) {
    for (const id of project.ids) {
      const matches = providers.get(id) ?? [];
      matches.push(project);
      providers.set(id, matches);
    }
  }
  const link = (from, to, kind, path, detail) => {
    if (from.id === to.id) return;
    const key = JSON.stringify([from.id,to.id,kind]);
    if (!edges.has(key)) edges.set(key, {from:from.id, to:to.id, kind, evidence:[]});
    const {evidence} = edges.get(key);
    if (!evidence.some(item => item.path === path && item.detail === detail)) evidence.push({path,detail});
  };
  const matchingProjects = label => projects.filter(item =>
    [item.name,...item.ids].some(value => value.toLowerCase() === label.toLowerCase()));
  for (const project of projects) {
    for (const {id,path} of project.dependencies) {
      const matches = providers.get(id) ?? [];
      if (matches.length === 1) link(project,matches[0],'declared',path,id);
    }
    for (const {kind,target,path,from,label} of project.references) {
      if (kind === 'flow') {
        const sources = matchingProjects(from);
        const targets = matchingProjects(target);
        if (sources.length === 1 && targets.length === 1) link(sources[0],targets[0],'flow',(project.location ?? project.name)+'/'+path,label);
      } else if (/^(?:\.\.?\/)/.test(target)) {
        const resolved = relativeTarget(project,path,target).join('/');
        const matches = projects.filter(other => {
          const location = other.location ?? other.name;
          return other.id !== project.id && inside(resolved,location);
        });
        const depth = Math.max(0,...matches.map(other => (other.location ?? other.name).length));
        const owners = matches.filter(other => (other.location ?? other.name).length === depth);
        if (owners.length === 1) {
          const to = owners[0];
          const subpath = resolved.slice(depth+1);
          if (kind === 'doc' || !subpath || to.roots.includes(subpath)) link(project,to,kind === 'local' ? 'declared' : 'hint',path,target);
        }
      } else if (kind === 'doc') {
        const identity = repository(target);
        if (!identity) continue;
        const matches = projects.filter(other => other.ids.some(id => id.toLowerCase() === identity));
        if (matches.length === 1) {
          link(project,matches[0],'hint',path,target);
        } else if (!matches.length) {
          const slug = identity.split('/').at(-1);
          const candidates = projects.filter(other => other.name.toLowerCase() === slug && other.ids.includes(slug));
          if (candidates.length === 1) link(project,candidates[0],'hint',path,target+' · matching package name');
        }
      }
    }
  }
  return [...edges.values()];
}

export function traceRoute(edges, start, end) {
  function search(candidates) {
    const queue = [{node:start, path:[]}];
    const seen = new Set([start]);
    for (const {node,path} of queue) {
      for (const edge of candidates) {
        if (edge.from !== node || seen.has(edge.to)) continue;
        const next = [...path,edge];
        if (edge.to === end) return next;
        seen.add(edge.to);
        queue.push({node:edge.to,path:next});
      }
    }
    return [];
  }
  const documented = search(edges.filter(edge => edge.kind === 'flow'));
  if (documented.length) return documented;
  const declared = search(edges.filter(edge => edge.kind === 'declared'));
  return declared.length ? declared : search(edges);
}

export function arrangeGraph(projects, edges) {
  const adjacency = new Map(projects.map(({id}) => [id,new Set()]));
  for (const edge of edges) {
    adjacency.get(edge.from).add(edge.to);
    adjacency.get(edge.to).add(edge.from);
  }
  const remaining = new Set(projects.map(({id}) => id));
  const isolated = [];
  const positions = new Map();
  let offset = 0;
  while (remaining.size) {
    const [center] = [...remaining].sort((a,b) => adjacency.get(b).size-adjacency.get(a).size);
    if (!adjacency.get(center).size) {
      isolated.push(...remaining);
      break;
    }
    let ring = [center];
    let radius = 0;
    const relative = [];
    remaining.delete(center);
    while (ring.length) {
      radius = radius ? Math.max(radius+180, ring.length*230/(2*Math.PI)) : 0;
      ring.forEach((id,index) => {
        const angle = 2*Math.PI*index/ring.length - Math.PI/2;
        relative.push([id,Math.cos(angle)*radius,Math.sin(angle)*radius]);
      });
      const next = [...new Set(ring.flatMap(id => [...adjacency.get(id)]))].filter(id => remaining.delete(id));
      if (!radius && next.length) radius = 30;
      ring = next;
    }
    for (const [id,x,y] of relative) positions.set(id,{x:Math.round(x+offset+radius),y:Math.round(y+radius)});
    offset += 2*radius+290;
  }
  const columns = Math.max(3,Math.ceil(Math.sqrt(isolated.length)));
  const bottom = positions.size ? Math.max(...[...positions.values()].map(point => point.y))+140 : 0;
  isolated.forEach((id,index) => positions.set(id,{x:(index%columns)*250,y:bottom+Math.floor(index/columns)*108}));
  return positions;
}

export function projectJourneys(projects) {
  return projects.flatMap(project => (project.journeys ?? []).map((journey,index) => ({
    ...journey,
    id:JSON.stringify([project.id,index]),
    projectId:project.id,
    title:project.name+' · '+journey.title,
    source:(project.location ?? project.name)+'/'+journey.source
  })));
}
