import {inspect, connections, discoverProjects, eligible, traceRoute, arrangeGraph, projectJourneys} from './analysis.js';

const $ = id => document.getElementById(id);
const canvas = $('canvas');
const world = $('world');
const svg = $('edges');
const key = 'awf-atlas-workspaces-v1';
function loadWorkspaces() {
  const initial = {active:'default',spaces:[{id:'default',name:'Ma carte',projects:[]}]};
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.spaces?.some(space => space.id === saved.active)) return saved;
    const legacy = JSON.parse(localStorage.getItem('awf-atlas-v1'));
    if (Array.isArray(legacy)) initial.spaces[0].projects = legacy;
  } catch { /* Start with an empty map. */ }
  return initial;
}
const workspaceState = loadWorkspaces();
const currentSpace = () => workspaceState.spaces.find(space => space.id === workspaceState.active);
let projects = currentSpace().projects;
let selected = null;
let selectedDetail = null;
let view = { x: 0, y: 0, scale: 1 };
let edges = connections(projects);
let pointer;
let importing = false;
let dragDepth = 0;
let focus = false;
let selectedEdge = null;
let route = [];
let routeIndex = -1;
let routeTimer;
let journeys = [];
let guidedIndex = -1;
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const width = 196;
const height = 64;
const colors = {flow:'Flux documenté',declared:'Déclaration',hint:'Indice documentaire'};
const relationLabel = edge => edge.kind === 'flow' ? edge.evidence[0].detail : edge.kind === 'declared' ? 'dépend de' : 'référence';

function element(tag, label, className) {
  const node = document.createElement(tag);
  if (label !== undefined) node.textContent = label;
  if (className) node.className = className;
  return node;
}

function action(label, run, className) {
  const button = element('button',label,className);
  button.onclick = run;
  return button;
}

function save() {
  currentSpace().projects = projects;
  try { localStorage.setItem(key,JSON.stringify(workspaceState)); }
  catch { $('status').textContent = 'Stockage saturé. Exporte la carte pour la conserver.'; }
}

function syncWorkspaceControls() {
  const picker = $('workspaces');
  picker.replaceChildren(...workspaceState.spaces.map(space => {
    const option = element('option',space.name);
    option.value = space.id;
    return option;
  }));
  picker.value = workspaceState.active;
  picker.disabled = importing;
  $('new-workspace').disabled = importing;
  $('clear-workspace').disabled = importing;
  $('clear-workspace').hidden = !projects.length && !(currentSpace().codexJourneys?.length);
}

function openWorkspace(id) {
  workspaceState.active = id;
  projects = currentSpace().projects;
  selected = null;
  selectedDetail = null;
  focus = false;
  $('search').value = '';
  $('routes').open = false;
  update();
  fit();
}

$('workspaces').onchange = event => openWorkspace(event.target.value);
$('new-workspace').onclick = () => {
  const name = window.prompt('Nom du nouvel espace', 'Espace '+(workspaceState.spaces.length+1))?.trim();
  if (!name) return;
  const id = crypto.randomUUID();
  workspaceState.spaces.push({id,name,projects:[]});
  openWorkspace(id);
};
$('clear-workspace').onclick = () => {
  if (!window.confirm('Retirer tous les projets et parcours de « '+currentSpace().name+' » ?')) return;
  currentSpace().projects = [];
  currentSpace().codexJourneys = [];
  openWorkspace(workspaceState.active);
};

function applyView() {
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  const depth = view.scale >= 1.45 ? 'details' : view.scale >= .65 ? 'structure' : 'overview';
  const changed = world.dataset.depth !== depth;
  world.dataset.depth = depth;
  if (changed) drawEdges();
  $('zoom').value = Math.round(view.scale * 100) + ' %';
  $('zoom-level').textContent = {overview:'Vue d’ensemble',structure:'Structure',details:'Détails et sources'}[depth];
}

function fit() {
  if (!projects.length) { view = {x:0,y:0,scale:1}; applyView(); return; }
  const left = Math.min(...projects.map(p => p.x));
  const right = Math.max(...projects.map(p => p.x)) + width;
  const top = Math.min(...projects.map(p => p.y));
  const bottom = Math.max(...projects.map(p => p.y)) + height;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const scale = Math.max(.12,Math.min(1.2,(w-54)/(right-left+220),(h-104)/(bottom-top+180)));
  view = {x:(w - (left+right)*scale)/2,y:(h - 38 - (top+bottom)*scale)/2,scale};
  applyView();
}

function zoom(multiplier,x = canvas.clientWidth / 2,y = canvas.clientHeight / 2) {
  const scale = Math.max(.12,Math.min(3,view.scale*multiplier));
  const ratio = scale/view.scale;
  view = {x:x-(x-view.x)*ratio,y:y-(y-view.y)*ratio,scale};
  applyView();
}

function visibleEdges() {
  return edges.filter(e => e.kind !== 'hint' || $('hypotheses').checked);
}

function svgNode(name, attributes) {
  const node = document.createElementNS(svg.namespaceURI,name);
  for (const [key,value] of Object.entries(attributes)) node.setAttribute(key,value);
  return node;
}

for (const [id,color] of [['flow','#d4ff24'],['declared','#80aaf3'],['hint','#a4a8ba'],['active','#d4ff24']]) {
  const marker = svgNode('marker',{id:'arrow-'+id,viewBox:'0 0 8 8',refX:7,refY:4,markerWidth:7,markerHeight:7,orient:'auto',markerUnits:'userSpaceOnUse'});
  marker.append(svgNode('path',{d:'M0 0L8 4L0 8Z',fill:color}));
  svg.querySelector('defs').append(marker);
}

function neighborhood() {
  const ids = new Set([selected]);
  for (const edge of visibleEdges()) {
    if (edge.from === selected) ids.add(edge.to);
    if (edge.to === selected) ids.add(edge.from);
  }
  return ids;
}

function drawEdges() {
  const byId = new Map(projects.map(p => [p.id,p]));
  const lines = $('edge-lines');
  const motion = $('edge-motion');
  lines.replaceChildren();
  motion.replaceChildren();
  const neighbors = focus ? neighborhood() : null;
  const routeEdge = route[routeIndex];
  const detailed = world.dataset.depth === 'details';
  const compact = world.dataset.depth === 'overview';
  const titles = new Map([...$('nodes').querySelectorAll('.node')].map(node => [node.dataset.id,node.querySelector('.project-title')]));
  const bound = (project,angle) => {
    const title = titles.get(project.id);
    if (!detailed || !title) return compact ? 22 : 28;
    return Math.min(title.offsetWidth/2/Math.abs(Math.cos(angle)),title.offsetHeight/2/Math.abs(Math.sin(angle)));
  };
  for (const edge of visibleEdges()) {
    if (neighbors && edge.from !== selected && edge.to !== selected && !route.includes(edge)) continue;
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    const dx = to.x-from.x;
    const dy = to.y-from.y;
    const angle = Math.atan2(dy,dx);
    const separation = {hint:-.42,declared:.22,flow:-.12}[edge.kind];
    const startRadius = bound(from,angle+separation);
    const endRadius = bound(to,angle-separation)+3;
    const x1 = from.x+width/2+startRadius*Math.cos(angle+separation);
    const y1 = from.y+height/2+startRadius*Math.sin(angle+separation);
    const x2 = to.x+width/2-endRadius*Math.cos(angle-separation);
    const y2 = to.y+height/2-endRadius*Math.sin(angle-separation);
    const mx = (x1+x2)/2;
    const my = (y1+y2)/2;
    const bend = {hint:-25,declared:19,flow:-7}[edge.kind];
    const cx = mx-bend*Math.sin(angle);
    const cy = my+bend*Math.cos(angle);
    const d = `M${x1} ${y1} Q${cx} ${cy} ${x2} ${y2}`;
    const active = edge === selectedEdge || edge === routeEdge || (!routeEdge && (edge.from === selected || edge.to === selected));
    const group = svgNode('g',{class:'edge '+edge.kind+(active?' active':''),role:'button',tabindex:'0','aria-label':from.name+' vers '+to.name+' · '+colors[edge.kind]});
    const line = svgNode('path',{d,class:'edge-line','marker-end':'url(#arrow-'+(active?'active':edge.kind)+')'});
    const hit = svgNode('path',{d,class:'edge-hit'});
    group.append(line,hit);
    const choose = () => { selectedDetail=null; selectedEdge=edge; inspector(); drawEdges(); };
    group.addEventListener('click',choose);
    group.addEventListener('keydown',event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); }
    });
    {
      const label = svgNode('text',{x:(mx+cx)/2,y:(my+cy)/2-8,class:'edge-label','text-anchor':'middle'});
      label.textContent = relationLabel(edge);
      group.append(label);
    }
    lines.append(group);
    if (edge === routeEdge && !motionPreference.matches) {
      const dot = svgNode('circle',{r:5,class:'flow-dot'});
      dot.append(svgNode('animateMotion',{path:d,dur:'1.4s',repeatCount:'indefinite'}));
      motion.append(dot);
    }
  }
}

function select(id) {
  selected = id;
  selectedDetail = null;
  selectedEdge = null;
  if (!id) focus = false;
  render();
}

function reveal(project, detail = false) {
  select(project.id);
  if (detail) view.scale = Math.max(view.scale,1.55);
  view.x = canvas.clientWidth/2 - (project.x + width/2)*view.scale;
  view.y = canvas.clientHeight/2 - (project.y + height/2)*view.scale;
  applyView();
}

function position(node, project) {
  node.style.transform = `translate(${project.x}px,${project.y}px)`;
}

const projectColors = ['#d4ff66','#80aaf3','#c39bff','#ffbf80','#64d9bc','#f58abb','#f5d477'];
function projectColor(name) {
  let index = 0;
  for (const char of name.toLowerCase()) index = (index*31+char.codePointAt(0))%projectColors.length;
  return projectColors[index];
}

function projectDetails(project) {
  const details = [];
  const components = new Map();
  for (const journey of project.journeys ?? []) {
    for (const [from,to,payload,,source] of journey.steps) {
      for (const label of [from,to]) {
        if (!components.has(label)) components.set(label,{kind:'Composant',label,note:payload,source:source ?? journey.source,relation:'documente'});
      }
    }
  }
  details.push(...[...components.values()].slice(0,4));
  for (const summary of project.summaries.slice(0,2)) details.push({
    kind:'Documentation',label:summary.title,note:summary.path,source:summary.path,relation:'décrit dans'
  });
  const dependencies = new Map();
  for (const {id,path} of project.dependencies) {
    if (!dependencies.has(id)) dependencies.set(id,{kind:'Dépendance',label:id,note:'Déclarée dans le manifeste',source:path,relation:'déclare'});
  }
  details.push(...[...dependencies.values()].slice(0,3));
  if (details.length < 3) {
    for (const id of project.ids.slice(0,3-details.length)) details.push({
      kind:'Identifiant',label:id,note:'Identifiant déclaré ou documenté',relation:'identifié par'
    });
  }
  return details.slice(0,8);
}

function clusterDetails(cluster,project) {
  const details = projectDetails(project);
  if (!details.length) return;
  cluster.classList.add('has-details');
  const radius = details.length > 6 ? 123 : 105;
  const halo = element('div',undefined,'project-halo');
  halo.style.setProperty('--halo-size',2*(radius+26)+'px');
  halo.setAttribute('aria-hidden','true');
  cluster.append(halo);
  const links = svgNode('svg',{class:'detail-links','aria-hidden':'true'});
  cluster.append(links);
  details.forEach((detail,index) => {
    const angle = -Math.PI/2 + Math.PI*2*index/details.length;
    const dx = radius*Math.cos(angle);
    const dy = radius*Math.sin(angle);
    const x = width/2+dx;
    const y = height/2+dy;
    const line = svgNode('line',{x1:width/2,y1:height/2,x2:x,y2:y});
    const label = svgNode('text',{x:width/2+dx*.53,y:height/2+dy*.53-5,'text-anchor':'middle'});
    label.textContent = detail.relation;
    links.append(line,label);
    const card = action(undefined,() => {
      selected = project.id;
      selectedEdge = null;
      selectedDetail = detail;
      inspector();
    },'detail-node');
    card.style.left = x+'px';
    card.style.top = y+'px';
    card.append(element('small',detail.kind,'detail-kind'),element('strong',detail.label),element('small',detail.note,'detail-note'));
    card.title = detail.kind+' · '+detail.label;
    cluster.append(card);
  });
}

function inspector() {
  const panel = $('inspector');
  const project = projects.find(p => p.id === selected);
  panel.hidden = !project && !selectedEdge;
  panel.replaceChildren();
  if (selectedEdge) {
    const edge = selectedEdge;
    const from = projects.find(p => p.id === edge.from);
    const to = projects.find(p => p.id === edge.to);
    panel.append(action('Fermer',() => select(selected)),element('h2',colors[edge.kind]),action(from.name,() => reveal(from)),element('p',relationLabel(edge)),action(to.name,() => reveal(to)));
    const evidence = element('ul');
    for (const item of edge.evidence) evidence.append(element('li',item.path+' · '+item.detail));
    panel.append(evidence);
    return;
  }
  if (!project) return;
  if (selectedDetail) {
    const detail = selectedDetail;
    panel.append(action('Retour au projet',() => select(project.id)),element('p',project.name+' / '+detail.kind),element('h2',detail.label),element('p',detail.note));
    if (detail.source) panel.append(element('h3','Source'),element('code',detail.source));
    return;
  }
  panel.append(action('Fermer',() => select(null)),element('h2',project.name));
  if (project.location && project.location !== project.name) panel.append(element('small',project.location));
  panel.append(element('p',project.ids.join(' · ') || 'Dossier'));
  for (const {title,path} of project.summaries) {
    panel.append(element('p',title),element('small',path));
  }
  if (projectDetails(project).length) panel.append(action('Centrer et explorer',() => reveal(project,true)));
  panel.append(element('h3','Connexions'));
  const related = visibleEdges().filter(e => e.from === selected || e.to === selected);
  if (!related.length) panel.append(element('p','Aucun lien visible avec les autres dossiers.'));
  const list = element('ul');
  for (const edge of related) {
    const outgoing = edge.from === selected;
    const target = projects.find(p => p.id === (outgoing ? edge.to : edge.from));
    const item = element('li');
    item.append(action(target.name,() => reveal(target)),element('small',colors[edge.kind]+' · '+(outgoing ? 'sortante' : 'entrante')));
    for (const evidence of edge.evidence) item.append(element('small',evidence.path+' · '+evidence.detail));
    list.append(item);
  }
  panel.append(list,action('Retirer de la carte',() => {
    projects = projects.filter(p => p.id !== selected);
    selected = null;
    update();
    if (!projects.length) fit();
  },'remove'));
}

function render() {
  const query = $('search').value.trim().toLowerCase();
  $('projects').replaceChildren();
  $('nodes').replaceChildren();
  $('project-count').textContent = projects.length;
  $('empty').hidden = Boolean(projects.length);
  $('export').disabled = !projects.length;
  $('sample').hidden = Boolean(projects.length);
  const neighbors = focus ? neighborhood() : null;
  $('focus').disabled = !selected;
  $('focus').setAttribute('aria-pressed',String(focus));
  $('explore').hidden = !projects.length && !journeys.length && $('analyze-codex').hidden;
  for (const project of projects) {
    const matches = [project.name,...project.ids].some(value => value.toLowerCase().includes(query));
    if (matches) {
      const row = action(project.name,() => reveal(project));
      row.setAttribute('aria-current',String(project.id === selected));
      $('projects').append(row);
    }
    const cluster = element('div',undefined,'project-cluster');
    cluster.style.setProperty('--cluster-color',projectColor(project.name));
    position(cluster,project);
    const card = action(undefined,event => {
      if (event.detail > 1) reveal(project,true);
      else select(project.id);
    },'node');
    card.dataset.id = project.id;
    card.classList.toggle('selected',project.id === selected);
    const routeNode = route[routeIndex];
    cluster.classList.toggle('dim',!matches || (focus && !neighbors.has(project.id) && !route.some(edge => edge.from === project.id || edge.to === project.id)));
    card.classList.toggle('in-route',routeNode?.from === project.id || routeNode?.to === project.id);
    card.dataset.kind = project.kind ?? 'folder';
    const icon = element('span',undefined,'graph-icon');
    icon.setAttribute('aria-hidden','true');
    icon.append(element('span'));
    const orb = element('span',undefined,'project-orb');
    orb.append(icon);
    card.title = project.name+' · '+project.files+' fichiers analysés';
    const title = element('span',undefined,'project-title');
    title.append(element('small','Projet'),element('strong',project.name),element('small',project.files+' fichiers analysés'));
    card.append(orb,title);
    clusterDetails(cluster,project);
    cluster.append(card);
    $('nodes').append(cluster);
  }
  drawEdges();
  inspector();
}

function update() {
  clearRoute();
  selectedEdge = null;
  edges = connections(projects);
  syncRoutes();
  syncWorkspaceControls();
  render();
  $('status').value = `${projects.length} dossiers · ${visibleEdges().length} liens`;
  save();
}

async function ingest(groups) {
  if (!groups.length) { $('status').value = 'Choisis ou dépose un dossier contenant des fichiers.'; return; }
  $('status').value = 'Analyse des dossiers…';
  const discoveries = groups.map(group => ({group,children:discoverProjects(group)}));
  const analyzed = await Promise.all(discoveries.flatMap(({children}) => children.map(async child => ({
    ...await inspect(child.name,child.files),
    location:child.location,
    kind:child.kind
  }))));
  for (const {group,children} of discoveries) {
    if (children.some(child => child.location === group.name)) continue;
    const childNames = new Set(children.map(child => child.location.split('/')[1]));
    projects = projects.filter(project => project.location || project.name !== group.name ||
      ![...project.roots,...project.summaries.map(summary => summary.path)].some(path => childNames.has(path.split('/')[0])));
  }
  if (!projects.some(project => project.id === selected)) selected = null;
  for (const project of analyzed) {
    const existing = projects.filter(p => p.name === project.name);
    const duplicate = existing.find(p => p.location === project.location) ?? existing.find(p => !p.location && (p.name === project.location ||
      (p.ids.length && JSON.stringify([...p.ids].sort()) === JSON.stringify([...project.ids].sort()))));
    if (duplicate) {
      Object.assign(duplicate,project);
      continue;
    }
    let slot = 0;
    while (projects.some(p => Math.abs(p.x-(slot%3)*272) < width+16 && Math.abs(p.y-Math.floor(slot/3)*130) < height+16)) slot++;
    projects.push({...project,id:crypto.randomUUID(),x:(slot%3)*272,y:Math.floor(slot/3)*130});
  }
  update();
  fit();
  if (analyzed.every(p => !p.files)) $('status').value = 'Aucun manifeste ou document pris en charge dans les dossiers ajoutés.';
}

async function runImport(read) {
  if (importing) return;
  importing = true;
  syncWorkspaceControls();
  $('status').value = 'Lecture des dossiers…';
  try { await ingest(await read()); }
  catch { $('status').value = 'Lecture interrompue. Réessaie avec le sélecteur de dossiers.'; }
  finally { importing = false; syncWorkspaceControls(); }
}

function groupsFromFiles(files) {
  const roots = new Map();
  for (const file of files) {
    const [name,...parts] = file.webkitRelativePath.split('/');
    if (!parts.length) continue;
    if (!roots.has(name)) roots.set(name,{name,files:[]});
    roots.get(name).files.push({path:parts.join('/'),file});
  }
  return [...roots.values()];
}

async function readEntry(entry, prefix, files) {
  const path = prefix ? prefix+'/'+entry.name : entry.name;
  if (prefix && entry.name === '.git') {
    if (entry.isFile) files.push({path,file:null});
    else if (entry.isDirectory) {
      const hasHead = await new Promise(resolve => entry.getFile('HEAD',{},() => resolve(true),() => resolve(false)));
      if (hasHead) files.push({path:path+'/HEAD',file:null});
    }
    return;
  }
  if (prefix && (entry.name.startsWith('.') || ['node_modules','vendor','dist','build','target','coverage','__pycache__'].includes(entry.name))) return;
  if (entry.isFile) {
    const file = eligible(path.slice(path.indexOf('/')+1),0)
      ? await new Promise(resolve => entry.file(resolve,() => resolve(null)))
      : null;
    files.push({path,file});
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((resolve,reject) => reader.readEntries(resolve,reject));
      if (!batch.length) break;
      for (const child of batch) await readEntry(child,path,files);
    }
  }
}

$('files').onchange = event => {
  const groups = groupsFromFiles(event.target.files);
  event.target.value = '';
  void runImport(async () => groups);
};
for (const id of ['import','empty-import']) $(id).onclick = () => $('files').click();
canvas.addEventListener('dragenter',event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  dragDepth++;
  $('drop').hidden = false;
});
canvas.addEventListener('dragover',event => event.preventDefault());
canvas.addEventListener('dragleave',() => {
  dragDepth = Math.max(0,dragDepth-1);
  if (!dragDepth) $('drop').hidden = true;
});
canvas.addEventListener('drop',event => {
  event.preventDefault();
  dragDepth = 0;
  $('drop').hidden = true;
  const entries = [...event.dataTransfer.items].map(item => item.webkitGetAsEntry?.()).filter(entry => entry?.isDirectory);
  const fallback = groupsFromFiles(event.dataTransfer.files);
  void runImport(async () => {
    if (!entries.length) return fallback;
    const groups = [];
    for (const entry of entries) {
      const files = [];
      await readEntry(entry,'',files);
      groups.push({name:entry.name,files:files.map(item => ({...item,path:item.path.slice(entry.name.length+1)}))});
    }
    return groups;
  });
});

canvas.addEventListener('pointerdown',event => {
  if (event.button !== 0 || pointer || event.target.closest('.controls,.empty,.edge,.journey,.detail-node')) return;
  const card = event.target.closest('.node');
  const project = card && projects.find(p => p.id === card.dataset.id);
  pointer = {id:event.pointerId,x:event.clientX,y:event.clientY,project,card,moved:false,
    startX:project ? project.x : view.x,startY:project ? project.y : view.y};
});
canvas.addEventListener('pointermove',event => {
  if (!pointer || pointer.id !== event.pointerId) return;
  const dx = event.clientX-pointer.x;
  const dy = event.clientY-pointer.y;
  if (!pointer.moved && Math.hypot(dx,dy) < 5) return;
  if (!pointer.moved) canvas.setPointerCapture(event.pointerId);
  pointer.moved = true;
  canvas.classList.add('panning');
  if (pointer.project) {
    pointer.project.x = pointer.startX + dx/view.scale;
    pointer.project.y = pointer.startY + dy/view.scale;
    position(pointer.card.closest('.project-cluster'),pointer.project);
    drawEdges();
  } else {
    view.x = pointer.startX+dx;
    view.y = pointer.startY+dy;
    applyView();
  }
});
function finishPointer(event) {
  if (!pointer || pointer.id !== event.pointerId) return;
  if (pointer.project && pointer.moved) save();
  if (!pointer.project && !pointer.moved && event.type === 'pointerup') select(null);
  pointer = null;
  canvas.classList.remove('panning');
}
for (const event of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(event,finishPointer);
window.addEventListener('pointerup',finishPointer);
canvas.addEventListener('wheel',event => {
  if (!projects.length || !$('journey').hidden) return;
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  zoom(Math.exp(-Math.max(-120,Math.min(120,event.deltaY))*.002),event.clientX-rect.left,event.clientY-rect.top);
},{passive:false});
canvas.addEventListener('keydown',event => {
  if (event.key === 'Escape') { select(null); canvas.focus(); return; }
  if (event.target !== canvas) return;
  if (event.key === '+' || event.key === '=') zoom(1.2);
  else if (event.key === '-') zoom(1/1.2);
  else if (event.key === 'ArrowLeft') view.x += 40;
  else if (event.key === 'ArrowRight') view.x -= 40;
  else if (event.key === 'ArrowUp') view.y += 40;
  else if (event.key === 'ArrowDown') view.y -= 40;
  else return;
  event.preventDefault();
  applyView();
});
$('search').oninput = render;
$('hypotheses').onchange = update;
$('focus').onclick = () => { focus = !focus; render(); };
$('layout').onclick = () => {
  const positions = arrangeGraph(projects,visibleEdges());
  for (const project of projects) Object.assign(project,positions.get(project.id));
  save();
  render();
  fit();
};

function syncRoutes() {
  for (const id of ['route-start','route-end']) {
    const select = $(id);
    const previous = select.value;
    select.replaceChildren(...projects.map(project => {
      const option = element('option',project.name);
      option.value = project.id;
      return option;
    }));
    if (projects.some(project => project.id === previous)) select.value = previous;
    else if (id === 'route-end' && projects.length > 1) select.selectedIndex = 1;
  }
  journeys = [...(currentSpace().codexJourneys ?? []),...projectJourneys(projects)];
  const picker = $('guided-route');
  const previous = picker.value;
  const options = journeys.map(journey => {
    const option = element('option',journey.title);
    option.value = journey.id;
    return option;
  });
  if (projects.length > 1 || !options.length) {
    const custom = element('option','Entre deux projets');
    custom.value = '';
    options.push(custom);
  }
  picker.replaceChildren(...options);
  if (journeys.some(journey => journey.id === previous)) picker.value = previous;
  $('route-endpoints').hidden = Boolean(picker.value);
  $('routes').hidden = projects.length < 2 && !journeys.length;

}

function playbackLabel(label) {
  $('route-play').textContent = label;
  $('journey-play').textContent = label;
}

function clearRoute() {
  clearTimeout(routeTimer);
  routeTimer = undefined;
  route = [];
  routeIndex = -1;
  guidedIndex = -1;
  $('journey').hidden = true;
  playbackLabel('Lire le parcours');
  $('route-status').value = '';
}

function showJourney(journey,index) {
  const opening = $('journey').hidden;
  guidedIndex = index;
  const [from,to,data,detail,evidence] = journey.steps[index];
  $('journey').hidden = false;
  if (opening) {
    $('routes').open = false;
    $('journey-play').focus({preventScroll:true});
  }
  $('journey-title').textContent = journey.title;
  $('journey-source').textContent = (journey.inferred ? 'Proposition Codex · ' : 'Parcours documentaire · ')+journey.source;
  $('journey-from').textContent = from;
  $('journey-to').textContent = to;
  $('journey-data').textContent = data;
  $('journey-detail').replaceChildren();
  if (detail) $('journey-detail').append(element('span',detail));
  if (evidence) $('journey-detail').append(element('small',evidence));
  $('route-status').value = `Étape ${index+1}/${journey.steps.length} · ${data}`;
  $('journey-steps').replaceChildren(...journey.steps.map(([sender,receiver,payload],step) => {
    const item = element('li');
    const button = action(undefined,() => {
      clearTimeout(routeTimer);
      routeTimer = undefined;
      playbackLabel('Reprendre');
      showJourney(journey,step);
      $('journey-steps').children[step].querySelector('button').focus();
    });
    button.append(element('strong',sender+' → '+receiver),element('small',payload));
    if (step === index) button.setAttribute('aria-current','step');
    item.append(button);
    return item;
  }));
}

function stepRoute(automatic,direction = 1) {
  const journey = journeys.find(item => item.id === $('guided-route').value);
  if (journey) {
    const count = journey.steps.length;
    showJourney(journey,(guidedIndex+direction+count)%count);
    scheduleRoute(automatic,guidedIndex,count);
    return;
  }
  if (!route.length) {
    route = traceRoute(visibleEdges(),$('route-start').value,$('route-end').value);
    if (!route.length) {
      $('route-status').value = 'Aucun parcours orienté entre ces projets dans la vue actuelle.';
      playbackLabel('Lire le parcours');
      return;
    }
  }
  routeIndex = (routeIndex+direction+route.length)%route.length;
  const edge = route[routeIndex];
  selectedDetail = null;
  selectedEdge = edge;
  const name = id => projects.find(project => project.id === id).name;
  $('route-status').value = `Étape ${routeIndex+1}/${route.length} · ${name(edge.from)} vers ${name(edge.to)} · ${relationLabel(edge)} · ${edge.evidence[0].path}`;
  render();
  scheduleRoute(automatic,routeIndex,route.length);
}

function scheduleRoute(automatic,index,count) {
  if (automatic && index+1 < count) {
    playbackLabel('Pause');
    routeTimer = setTimeout(() => stepRoute(true),3000);
  } else {
    routeTimer = undefined;
    playbackLabel('Lire le parcours');
  }
}

$('route-play').onclick = () => {
  if (routeTimer !== undefined) {
    clearTimeout(routeTimer);
    routeTimer = undefined;
    playbackLabel('Reprendre');
  } else stepRoute(true);
};
$('route-step').onclick = () => {
  clearTimeout(routeTimer);
  stepRoute(false);
};
$('route-prev').onclick = () => {
  clearTimeout(routeTimer);
  if (guidedIndex >= 0 || routeIndex >= 0) stepRoute(false,-1);
};
$('journey-play').onclick = $('route-play').onclick;
$('journey-prev').onclick = $('route-prev').onclick;
$('journey-next').onclick = $('route-step').onclick;
$('guided-route').onchange = () => {
  $('route-endpoints').hidden = Boolean($('guided-route').value);
  resetRouteView();
};
$('journey-close').onclick = () => {
  resetRouteView();
  $('routes').open = false;
  $('routes').querySelector('summary').focus();
};
function resetRouteView() { clearRoute(); selectedEdge = null; render(); }
$('route-stop').onclick = resetRouteView;
$('route-start').onchange = resetRouteView;
$('route-end').onchange = resetRouteView;
$('minus').onclick = () => zoom(1/1.2);
$('plus').onclick = () => zoom(1.2);
$('fit').onclick = fit;
$('sample').onclick = () => runImport(async () => {
  const file = (path,content) => ({path,file:new File([content],path)});
  return [
    {name:'orbite-ui',files:[file('package.json','{"name":"@orbite/ui","dependencies":{"@orbite/core":"workspace:*"}}')]},
    {name:'orbite-core',files:[file('package.json','{"name":"@orbite/core"}'),file('README.md','# Orbite Core\n[Guide](../orbite-docs/README.md)\n\n```mermaid\nflowchart LR\nui[orbite-ui] -->|Demande de génération| core[orbite-core]\ncore -->|Documentation générée| docs[orbite-docs]\n```')]},
    {name:'orbite-docs',files:[file('README.md','# Guide Orbite')]}
  ];
});
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({version:1,workspace:currentSpace().name,projects,edges,journeys},null,2)],{type:'application/json'}));
  const link = element('a');
  link.href = url;
  link.download = 'atlas.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
};
if (location.protocol === 'http:') {
  fetch('/codex-status').then(response => response.ok ? response.json() : null).then(status => {
    if (!status?.enabled) return;
    $('analyze-codex').hidden = false;
    render();
  }).catch(() => {});
}

$('analyze-codex').onclick = () => $('codex-documents').click();
$('codex-documents').onchange = async event => {
  const files = [...event.target.files];
  event.target.value = '';
  if (!files.length) return;
  if (files.length > 12 || files.reduce((total,file) => total+file.size,0) > 150000) {
    $('status').value = 'Sélectionne jusqu’à 12 documents, pour 150 Ko au total.';
    return;
  }
  if (!window.confirm('Envoyer ces documents à Codex pour déduire les échanges ?\n\n'+files.map(file => file.name).join('\n'))) return;
  const workspace = currentSpace();
  $('analyze-codex').disabled = true;
  $('status').value = 'Codex analyse les documents…';
  try {
    const documents = Object.fromEntries(await Promise.all(files.map(async (file,index) => [`${index+1} ${file.name}`,await file.text()])));
    const response = await fetch('/codex-journeys',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(documents)});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    workspace.codexJourneys = [...result.journeys.map(journey => ({...journey,id:crypto.randomUUID(),inferred:true})),...(workspace.codexJourneys ?? [])].slice(0,30);
    if (workspace === currentSpace()) {
      update();
      if (result.journeys.length) {
        $('guided-route').value = workspace.codexJourneys[0].id;
        $('route-endpoints').hidden = true;
        $('routes').open = true;
      }
      $('status').value = result.journeys.length ? `${result.journeys.length} parcours proposés par Codex` : 'Codex n’a trouvé aucun parcours suffisamment étayé.';
    } else save();
  } catch (error) {
    $('status').value = error.message || 'Impossible d’analyser les documents.';
  } finally { $('analyze-codex').disabled = false; }
};

update();
fit();
