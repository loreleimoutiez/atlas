import {inspect, connections, discoverProjects, eligible, traceRoute, arrangeGraph, projectJourneys} from './analysis.js';

const $ = id => document.getElementById(id);
const canvas = $('canvas');
const world = $('world');
const svg = $('edges');
const key = 'awf-atlas-workspaces-v1';
function loadWorkspaces() {
  const initial = {active:'default',spaces:[{id:'default',name:'My map',projects:[]}]};
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.spaces?.some(space => space.id === saved.active)) {
      const defaultSpace = saved.spaces.find(space => space.id === 'default');
      if (defaultSpace?.name === 'Ma carte') defaultSpace.name = initial.spaces[0].name;
      return saved;
    }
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
const touches = new Map();
let pinch = null;
let viewSaveTimer;
let importing = false;
let dragDepth = 0;
let focus = false;
let selectedEdge = null;
let route = [];
let routeIndex = -1;
let routeTimer;
let journeys = [];
let guidedIndex = -1;
let guidedJourney = null;
let searchMatches = [];
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const width = 196;
const height = 64;
const colors = {flow:'Documented flow',declared:'Declared dependency',hint:'Documentation hint'};
const relationLabel = edge => edge.kind === 'flow' ? edge.evidence[0].detail : edge.kind === 'declared' ? 'depends on' : 'references';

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
  currentSpace().camera = {...view};
  currentSpace().selection = {project:selected,detail:selectedDetail && detailKey(selectedDetail)};
  try { localStorage.setItem(key,JSON.stringify(workspaceState)); }
  catch { $('status').textContent = 'Local storage is full. Export the map to save a copy.'; }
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
  clearTimeout(viewSaveTimer);
  viewSaveTimer = undefined;
  save();
  workspaceState.active = id;
  projects = currentSpace().projects;
  selected = null;
  selectedDetail = null;
  focus = false;
  $('search').value = '';
  $('routes').open = false;
  restoreWorkspace();
}

$('workspaces').onchange = event => openWorkspace(event.target.value);
$('new-workspace').onclick = () => {
  const name = window.prompt('Name the new workspace', 'Workspace '+(workspaceState.spaces.length+1))?.trim();
  if (!name) return;
  const id = crypto.randomUUID();
  workspaceState.spaces.push({id,name,projects:[]});
  openWorkspace(id);
};
$('clear-workspace').onclick = () => {
  if (!window.confirm('Remove all projects and journeys from “'+currentSpace().name+'”?')) return;
  projects = [];
  currentSpace().codexJourneys = [];
  currentSpace().journeyPositions = {};
  openWorkspace(workspaceState.active);
};

const zoomThreshold = {structure:.8,concepts:1.55,details:2.15};
const zoomLabels = {overview:'Projects',structure:'Technologies and components',concepts:'Concepts',details:'Sources and dependencies'};

function detailDepth(detail) {
  if (detail.kind === 'Technology' || detail.kind === 'Component') return 'structure';
  if (detail.kind === 'Concept') return 'concepts';
  return 'details';
}

const detailLayers = [];
let pinnedDetail = null;

const zoomStep = 1.12;

function mapMetrics(scale) {
  const progress = Math.max(0,Math.min(1,(scale-1.25)/1.1));
  return {
    detailWidth:Math.min(84+20*progress,160/scale),
    detailHeight:Math.min(20+25*progress,66/scale),
    detailFont:Math.min(9+progress,16/scale),
    metaFont:Math.min(8,12/scale),
    metaLine:Math.min(11,14/scale)*progress,
    metaOpacity:progress,
    orb:Math.min(48+8*progress,84/scale),
    projectFont:Math.min(14,19/scale)
  };
}

function applyDetailDensity() {
  const depth = world.dataset.depth;
  const levels = Object.keys(zoomThreshold);
  const maxLevel = levels.indexOf(depth);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const scale = view.scale;
  const metrics = mapMetrics(scale);
  const center = {x:w/2,y:h/2};
  const overlaps = (a,b) => Math.abs(a.x-b.x) < a.halfW+b.halfW+8 &&
    Math.abs(a.y-b.y) < a.halfH+b.halfH+8;
  const onScreen = box => box.x+box.halfW >= 0 && box.x-box.halfW <= w &&
    box.y+box.halfH >= 0 && box.y-box.halfH <= h;
  const rect = (x,y,width,height) => ({x:view.x+x*scale,y:view.y+y*scale,halfW:width*scale/2,halfH:height*scale/2});
  const visible = new Set();
  const candidates = [];
  const occupied = [];
  const counts = new Map();
  const branches = new Set();
  const limit = Math.max(5,Math.min(18,Math.floor(w*h/31000)));
  let secondary = 0;
  if (maxLevel >= 0) {
    for (const project of projects) {
      const area = rect(project.x+width/2,project.y+height/2+10,
        Math.min(width,Math.max(metrics.orb,project.name.length*metrics.projectFont*.60)),metrics.orb+27);
      if (onScreen(area)) occupied.push(area);
    }
    for (const layer of detailLayers) {
      const level = levels.indexOf(layer.depth);
      const forced = layer.card.classList.contains('journey-target') || pointer?.card === layer.card ||
        (pinnedDetail?.projectId === layer.project.id && pinnedDetail.key === layer.card.dataset.detailKey);
      if (level > maxLevel && !forced) continue;
      const area = rect(layer.project.x+parseFloat(layer.card.style.left),
        layer.project.y+parseFloat(layer.card.style.top),metrics.detailWidth,metrics.detailHeight);
      if (!onScreen(area) && !forced) continue;
      const distance = Math.hypot((area.x-center.x)/Math.max(w,1),(area.y-center.y)/Math.max(h,1));
      candidates.push({layer,area,level,forced,distance});
    }
    candidates.sort((a,b) => Number(b.forced)-Number(a.forced) || a.level-b.level || a.distance-b.distance);
    for (const {layer,area,level,forced} of candidates) {
      const branch = JSON.stringify([layer.project.id,layer.line.dataset.parent || layer.depth]);
      const count = counts.get(branch) ?? 0;
      const expandsBranch = level === 1 && !branches.has(branch);
      if (!forced && (occupied.some(box => overlaps(box,area)) ||
        (expandsBranch && branches.size >= (depth === 'details' ? 4 : 3)) ||
        (level > 0 && (secondary >= limit || count >= (depth === 'details' ? 8 : 5))))) continue;
      occupied.push(area);
      visible.add(layer);
      if (level === 1) branches.add(branch);
      if (level > 0) {
        counts.set(branch,count+1);
        secondary++;
      }
    }
  }
  const visibleKeys = new Set([...visible].map(layer => JSON.stringify([layer.project.id,layer.card.dataset.detailKey])));
  for (const layer of detailLayers) {
    const hidden = !visible.has(layer) && !layer.card.classList.contains('journey-target');
    const parent = layer.line.dataset.parent;
    const edgeHidden = hidden || Boolean(parent && !visibleKeys.has(JSON.stringify([layer.project.id,parent])));
    layer.card.classList.toggle('density-hidden',hidden);
    layer.line.classList.toggle('density-hidden',edgeHidden);
    layer.label.classList.toggle('density-hidden',edgeHidden);
  }
  const status = $('detail-density');
  const omitted = candidates.length-visible.size;
  status.hidden = !omitted;
  status.textContent = omitted ? `${visible.size} of ${candidates.length} details in view · Pan or search to explore` : '';
}

function applyView() {
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  const depth = Object.keys(zoomThreshold).findLast(level => view.scale >= zoomThreshold[level]) ?? 'overview';
  const changed = world.dataset.depth !== depth || Number(world.dataset.scale) !== view.scale;
  world.dataset.depth = depth;
  world.dataset.scale = view.scale;
  for (const [name,value] of Object.entries(mapMetrics(view.scale))) {
    world.style.setProperty('--map-'+name,name === 'metaOpacity' ? value : value+'px');
  }
  if (changed) drawEdges();
  applyDetailDensity();
  $('zoom').value = Math.round(view.scale * 100) + ' %';
  $('zoom-level').textContent = zoomLabels[depth];
  world.classList.toggle('positions-locked',Boolean(currentSpace().locked));
  clearTimeout(viewSaveTimer);
  viewSaveTimer = setTimeout(() => { viewSaveTimer = undefined; save(); },220);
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
  pinnedDetail = null;
  const ratio = scale/view.scale;
  view = {x:x-(x-view.x)*ratio,y:y-(y-view.y)*ratio,scale};
  applyView();
}

function restoreWorkspace() {
  const {camera,selection} = currentSpace();
  if (camera && [camera.x,camera.y,camera.scale].every(Number.isFinite) && camera.scale >= .12 && camera.scale <= 3) view = {...camera};
  const project = projects.find(item => item.id === selection?.project);
  selected = project?.id ?? null;
  selectedDetail = project && projectDetails(project).find(detail => detailKey(detail) === selection.detail) || null;
  update();
  if (!camera || !projects.length) fit();
  else applyView();
}

window.addEventListener('pagehide',() => { if (viewSaveTimer !== undefined) save(); });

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
  $('journey-lines').replaceChildren();
  $('journey-nodes').replaceChildren();
  const neighbors = focus ? neighborhood() : null;
  const routeEdge = route[routeIndex];
  const radius = mapMetrics(view.scale).orb/2;
  for (const edge of visibleEdges()) {
    if (neighbors && edge.from !== selected && edge.to !== selected && !route.includes(edge)) continue;
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    const dx = to.x-from.x;
    const dy = to.y-from.y;
    const angle = Math.atan2(dy,dx);
    const separation = {hint:-.42,declared:.22,flow:-.12}[edge.kind];
    const startRadius = radius;
    const endRadius = radius+3;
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
    const group = svgNode('g',{class:'edge '+edge.kind+(active?' active':''),role:'button',tabindex:'0','aria-label':from.name+' to '+to.name+' · '+colors[edge.kind]});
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
  drawGuidedTransfer();
}

function transferNodes() {
  const step = guidedJourney?.steps[guidedIndex];
  if (!step) return [];
  const owner = projects.find(project => project.id === guidedJourney.projectId);
  const positionById = new Map([...$('nodes').children].map(cluster => [cluster.querySelector('.node').dataset.id,cluster]));
  return step.slice(0,2).map((label,index) => {
    const projectsByName = projects.filter(project => [project.name,...project.ids].some(id => normalizeQuery(id) === normalizeQuery(label)));
    const cluster = projectsByName.length === 1 ? positionById.get(projectsByName[0].id) : null;
    const projectCard = cluster?.querySelector('.project-orb');
    const ownerCluster = owner && positionById.get(owner.id);
    const component = ownerCluster && [...ownerCluster.querySelectorAll('.detail-node')].find(card =>
      (guidedJourney.lesson ? card.dataset.label : card.dataset.component) === label);
    if (projectCard || component) return {label,card:projectCard ?? component};
    const base = owner ?? projects[0] ?? {x:0,y:0};
    const card = element('div',label,'journey-virtual');
    const key = JSON.stringify([guidedJourney.id,label]);
    const placed = currentSpace().journeyPositions?.[key];
    card.dataset.journeyKey = key;
    card.style.left = (placed?.x ?? base.x+width/2+(index ? 105 : -105))+'px';
    card.style.top = (placed?.y ?? base.y-155)+'px';
    $('journey-nodes').append(card);
    return {label,card};
  });
}

function drawGuidedTransfer() {
  for (const card of $('nodes').querySelectorAll('.journey-target')) card.classList.remove('journey-target');
  const transfer = transferNodes();
  if (!transfer.length) return;
  for (const {card} of transfer) card.classList.add('journey-target');
  const origin = world.getBoundingClientRect();
  const [from,to] = transfer.map(({card}) => {
    const rect = card.getBoundingClientRect();
    return {x:(rect.left+rect.width/2-origin.left)/view.scale,y:(rect.top+rect.height/2-origin.top)/view.scale,
      halfWidth:rect.width/(2*view.scale),halfHeight:rect.height/(2*view.scale)};
  });
  const angle = Math.atan2(to.y-from.y,to.x-from.x);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const inset = point => Math.min(point.halfWidth/Math.abs(dx),point.halfHeight/Math.abs(dy));
  const start = inset(from);
  const end = inset(to)+4;
  const midX = (from.x+to.x)/2;
  const midY = (from.y+to.y)/2;
  const path = from.x === to.x && from.y === to.y
    ? `M${from.x+from.halfWidth} ${from.y} c55 -55 55 55 6 6`
    : `M${from.x+dx*start} ${from.y+dy*start} Q${midX+dy*22} ${midY-dx*22} ${to.x-dx*end} ${to.y-dy*end}`;
  const line = svgNode('path',{d:path,'marker-end':'url(#arrow-active)'});
  const group = $('journey-lines');
  group.append(line);
  if (!motionPreference.matches) {
    const dot = svgNode('circle',{r:5,class:'flow-dot'});
    dot.append(svgNode('animateMotion',{path,dur:(1.4/Number($('route-speed').value))+'s',repeatCount:'indefinite'}));
    group.append(dot);
  }
  group.dataset.centerX = midX;
  group.dataset.centerY = midY;
  group.dataset.spanX = Math.abs(to.x-from.x);
  group.dataset.spanY = Math.abs(to.y-from.y);
}

function frameTransfer() {
  const line = $('journey-lines').dataset;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const scale = Math.max(.12,Math.min(1.45,(w-32)/(Number(line.spanX)+162),(h-80)/(Number(line.spanY)+100)));
  view = {scale,x:w/2-Number(line.centerX)*scale,y:(h-36)/2-Number(line.centerY)*scale};
  applyView();
}

function normalizeQuery(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{Mark}/gu,'').trim().toLowerCase();
}

function openDetail(project,detail,center = false) {
  selected = project.id;
  selectedEdge = null;
  selectedDetail = detail;
  if (center) pinnedDetail = {projectId:project.id,key:detailKey(detail)};
  render();
  if (!center) { save(); return; }
  const cluster = [...$('nodes').children].find(item => item.querySelector('.node').dataset.id === project.id);
  const card = [...cluster.querySelectorAll('.detail-node')].find(item => item.getAttribute('aria-current') === 'true');
  if (!card) return;
  view.scale = Math.max(view.scale,zoomThreshold[detailDepth(detail)]);
  const x = Number.parseFloat(card.style.left);
  const y = Number.parseFloat(card.style.top);
  view.x = canvas.clientWidth/2 - (project.x+x)*view.scale;
  view.y = canvas.clientHeight/2 - (project.y+y)*view.scale;
  applyView();
}

function renderSearch(query) {
  const list = $('search-results');
  list.hidden = !query;
  list.replaceChildren();
  searchMatches = [];
  if (!query) return;
  const tokens = query.split(/\s+/);
  const add = (project,label,kind,fields,open) => {
    const name = normalizeQuery(label);
    const corpus = normalizeQuery([label,kind,project.name,...fields].join(' '));
    if (tokens.every(token => corpus.includes(token))) {
      const score = name === query ? 3 : name.startsWith(query) ? 2 : name.includes(query) ? 1 : 0;
      searchMatches.push({project,label,kind,score,open});
    }
  };
  for (const project of projects) {
    add(project,project.name,'Project',[project.location,...project.ids],() => reveal(project));
    for (const detail of projectDetails(project)) {
      add(project,detail.label,detail.kind,[detail.note,detail.source,...(detail.sources ?? [])],() => openDetail(project,detail,true));
    }
  }
  searchMatches.sort((a,b) => b.score-a.score || a.label.localeCompare(b.label));
  const count = searchMatches.length;
  list.append(element('p',count ? `${count} match${count === 1 ? '' : 'es'}${count > 40 ? ' · first 40 shown' : ''}` : 'No matches','search-count'));
  for (const {project,label,kind,open} of searchMatches.slice(0,40)) {
    const button = action(undefined,open);
    button.append(element('strong',label),element('small',kind === 'Project' ? kind : kind+' · '+project.name));
    list.append(button);
  }
}

function select(id) {
  selected = id;
  pinnedDetail = null;
  selectedDetail = null;
  selectedEdge = null;
  if (!id) focus = false;
  render();
  save();
}

function reveal(project, detail = false) {
  select(project.id);
  if (detail) view.scale = Math.max(view.scale,zoomThreshold.structure);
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

function detailKey(detail) {
  return JSON.stringify([detail.kind,detail.technology ?? '',detail.label]);
}

function projectDetails(project) {
  const details = [];
  const components = new Map();
  for (const journey of project.journeys ?? []) {
    for (const [from,to,payload,,source] of journey.steps) {
      for (const label of [from,to]) {
        const path = source ?? journey.source;
        const existing = components.get(label);
        if (!existing) components.set(label,{kind:'Component',label,note:payload,source:path,sources:[],relation:'documents'});
        else if (path !== existing.source && !existing.sources.includes(path)) existing.sources.push(path);
      }
    }
  }
  details.push(...components.values());
  const combined = Object.assign(Object.create(null),project.knowledge);
  for (const concept of project.codexKnowledge ?? []) {
    const group = combined[concept.technology] ?? [];
    const existing = group.find(item => item.label.toLowerCase() === concept.label.toLowerCase());
    combined[concept.technology] = existing
      ? group.map(item => item === existing ? {...item,sources:[...item.sources,...concept.sources]} : item)
      : [...group,{label:concept.label,sources:concept.sources}];
  }
  for (const [technology, concepts] of Object.entries(combined)) {
    if (!concepts.length) continue;
    details.push({kind:'Technology',label:technology,note:`${concepts.length} indexed concepts`,relation:'uses'});
    for (const concept of concepts) {
      const first = concept.sources[0];
      details.push({kind:'Concept',technology,label:concept.label, note:first.note, source:first.path,
        examples:concept.sources, sources:concept.sources.slice(1).map(item => item.path),relation:'includes'});
    }
  }
  for (const summary of project.summaries) details.push({
    kind:'Documentation',label:summary.title,note:summary.path,source:summary.path,relation:'described in'
  });
  const dependencies = new Map();
  for (const {id,path} of project.dependencies) {
    if (!dependencies.has(id)) dependencies.set(id,{kind:'Dependency',label:id,note:'Declared in the manifest',source:path,relation:'declares'});
  }
  details.push(...dependencies.values());
  for (const id of project.ids) details.push({
    kind:'Identifier',label:id,note:'Declared or documented identifier',relation:'identified by'
  });
  return details;
}

function clusterDetails(cluster,project) {
  const details = projectDetails(project);
  if (!details.length) return;
  cluster.classList.add('has-details');
  const root = {x:width/2,y:height/2};
  const parents = details.filter(detail => detail.kind !== 'Concept');
  const technologies = new Map(parents.filter(detail => detail.kind === 'Technology').map(detail => [detail.label,detailKey(detail)]));
  const positions = new Map();
  const slots = [{x:root.x,y:root.y}];
  const occupied = [root];
  const pitchX = 122;
  const pitchY = 66;
  // A shared grid keeps branches from covering each other. Manual positions take priority.
  for (const detail of details) {
    const key = detailKey(detail);
    const saved = project.detailPositions?.[key];
    if (saved) {
      positions.set(key,saved);
      occupied.push(saved);
    }
  }
  for (let ring = 1; slots.length < details.length*3+12; ring++) {
    for (let x = -ring; x <= ring; x++) {
      for (let y = -ring; y <= ring; y++) {
        if (Math.max(Math.abs(x),Math.abs(y)) === ring) slots.push({x:root.x+x*pitchX,y:root.y+y*pitchY,ring});
      }
    }
  }
  const available = slots.filter(slot => !occupied.some(used => Math.abs(used.x-slot.x) < 116 && Math.abs(used.y-slot.y) < 60));
  function place(detail,target,fillInner = false) {
    const key = detailKey(detail);
    if (positions.has(key)) return positions.get(key);
    let point;
    let distance = Infinity;
    for (const slot of available) {
      if (fillInner && slot.ring !== available[0].ring) break;
      const score = ((slot.x-target.x)/pitchX)**2+((slot.y-target.y)/pitchY)**2;
      if (score >= distance) continue;
      distance = score;
      point = slot;
    }
    point ??= {x:root.x,y:root.y+pitchY*(occupied.length+1)};
    positions.set(key,point);
    const index = available.indexOf(point);
    if (index >= 0) available.splice(index,1);
    return point;
  }
  const primary = [
    ...parents.filter(detail => detail.kind === 'Technology'),
    ...parents.filter(detail => detail.kind === 'Component')
  ];
  const references = parents.filter(detail => detailDepth(detail) === 'details');
  const radius = 98;
  primary.forEach((detail,index) => {
    const angle = -Math.PI/2 + Math.PI*2*index/primary.length;
    place(detail,{x:root.x+radius*Math.cos(angle),y:root.y+radius*Math.sin(angle)},true);
  });
  const conceptParents = new Map();
  for (const detail of details.filter(item => item.kind === 'Concept')) {
    const parentKey = technologies.get(detail.technology);
    const parent = positions.get(parentKey) ?? root;
    let target = conceptParents.get(parentKey);
    if (!target) {
      const angle = Math.atan2(parent.y-root.y,parent.x-root.x);
      target = {x:parent.x+pitchX*Math.cos(angle),y:parent.y+pitchY*Math.sin(angle)};
      conceptParents.set(parentKey,target);
    }
    place(detail,target);
  }
  const outer = radius+110;
  references.forEach((detail,index) => {
    const angle = Math.PI*2*index/references.length;
    place(detail,{x:root.x+outer*Math.cos(angle),y:root.y+outer*Math.sin(angle)});
  });
  const halo = element('div',undefined,'project-halo');
  halo.style.setProperty('--halo-size',2*(radius+22)+'px');
  halo.setAttribute('aria-hidden','true');
  cluster.append(halo);
  const links = svgNode('svg',{class:'detail-links','aria-hidden':'true'});
  cluster.append(links);
  details.forEach(detail => {
    const key = detailKey(detail);
    const {x,y} = positions.get(key);
    const parentKey = technologies.get(detail.technology) ?? '';
    const parent = positions.get(parentKey) ?? root;
    const line = svgNode('line',{x1:parent.x,y1:parent.y,x2:x,y2:y});
    const label = svgNode('text',{x:(parent.x+x)/2,y:(parent.y+y)/2-5,'text-anchor':'middle'});
    label.textContent = detail.relation;
    line.dataset.reveal = label.dataset.reveal = detailDepth(detail);
    line.dataset.detail = key;
    line.dataset.parent = parentKey;
    links.append(line,label);
    const isSelected = selected === project.id && selectedDetail && detailKey(selectedDetail) === key;
    const card = action(undefined,() => openDetail(project,detail),'detail-node');
    card.dataset.detailKey = key;
    card.dataset.reveal = detailDepth(detail);
    card.dataset.label = detail.label;
    card.dataset.component = detail.kind === 'Component' ? detail.label : '';
    card.classList.toggle('detail-selected',Boolean(isSelected));
    if (isSelected) card.setAttribute('aria-current','true');
    card.style.left = x+'px';
    card.style.top = y+'px';
    card.append(element('small',detail.kind,'detail-kind'),element('strong',detail.label),element('small',detail.note,'detail-note'));
    card.title = detail.kind+' · '+detail.label;
    cluster.append(card);
    detailLayers.push({project,card,line,label,depth:detailDepth(detail)});
  });
}

function inspector() {
  const panel = $('selection-details');
  const project = projects.find(p => p.id === selected);
  $('inspector').hidden = !project && !selectedEdge && !guidedJourney;
  panel.replaceChildren();
  if (selectedEdge) {
    const edge = selectedEdge;
    const from = projects.find(p => p.id === edge.from);
    const to = projects.find(p => p.id === edge.to);
    panel.append(action('Close',() => select(selected)),element('h2',colors[edge.kind]),action(from.name,() => reveal(from)),element('p',relationLabel(edge)),action(to.name,() => reveal(to)));
    const evidence = element('ul');
    for (const item of edge.evidence) evidence.append(element('li',item.path+' · '+item.detail));
    panel.append(evidence);
    return;
  }
  if (!project) return;
  if (selectedDetail) {
    const detail = selectedDetail;
    panel.append(action('Back to project',() => select(project.id)),element('p',project.name+' / '+detail.kind),element('h2',detail.label),element('p',detail.note));
    if (detail.kind === 'Technology') {
      const list = element('ul');
      for (const concept of projectDetails(project).filter(item => item.technology === detail.label)) {
        const row = element('li');
        row.append(action(concept.label,() => openDetail(project,concept)));
        list.append(row);
      }
      panel.append(list);
    }
    if (detail.technology) {
      const technology = projectDetails(project).find(item => item.kind === 'Technology' && item.label === detail.technology);
      if (technology) panel.append(action('Back to '+technology.label,() => openDetail(project,technology)));
    }
    for (const example of detail.examples ?? []) {
      const section = element('article',undefined,'concept-evidence');
      section.append(element('code',example.path,'source-path'),element('p',example.note));
      if (example.code) {
        const code = element('pre');
        code.append(element('code',example.code));
        section.append(code);
      }
      panel.append(section);
    }
    if (detail.examples?.length > 1) {
      const statements = detail.examples.map(example => example.note);
      const statusDiffers = statements.some(note => /\b(?:deprecated|removed|unsupported|no longer)\b/i.test(note)) &&
        statements.some(note => /\b(?:enabled|supported|available|recommended)\b/i.test(note) &&
          !/\b(?:deprecated|removed|unsupported|no longer|not)\b/i.test(note));
      panel.append(element('p',statusDiffers
        ? 'The sources use different status language. Check their scope or version before drawing a conclusion.'
        : 'Compare the cited sources for differences in scope, version, or implementation.'));
    }
    for (const source of detail.examples ? [] : [detail.source,...(detail.sources ?? [])].filter(Boolean)) {
      panel.append(element('code',source,'source-path'));
    }
    const related = journeys.filter(journey => journey.projectId === project.id &&
      journey.steps.some(([from,to]) => from === detail.label || to === detail.label));
    for (const journey of related) panel.append(action('Play: '+journey.title,() => {
      $('guided-route').value = journey.id;
      $('guided-route').onchange();
      stepRoute(true);
    },'detail-journey'));
    return;
  }
  panel.append(action('Close',() => select(null)),element('h2',project.name));
  if (project.location && project.location !== project.name) panel.append(element('small',project.location));
  panel.append(element('p',project.ids.join(' · ') || 'Folder'));
  for (const {title,path} of project.summaries) {
    panel.append(element('p',title),element('small',path));
  }
  const technologyList = projectDetails(project).filter(detail => detail.kind === 'Technology');
  if (technologyList.length) {
    panel.append(element('h3','Technologies'));
    const list = element('ul');
    for (const detail of technologyList) {
      const row = element('li');
      row.append(action(detail.label,() => openDetail(project,detail)));
      list.append(row);
    }
    panel.append(list);
  }
  if (projectDetails(project).length) panel.append(action('Center and explore',() => reveal(project,true)));
  panel.append(element('h3','Connections'));
  const related = visibleEdges().filter(e => e.from === selected || e.to === selected);
  if (!related.length) panel.append(element('p','No visible links to other folders.'));
  const list = element('ul');
  for (const edge of related) {
    const outgoing = edge.from === selected;
    const target = projects.find(p => p.id === (outgoing ? edge.to : edge.from));
    const item = element('li');
    item.append(action(target.name,() => reveal(target)),element('small',colors[edge.kind]+' · '+(outgoing ? 'outgoing' : 'incoming')));
    for (const evidence of edge.evidence) item.append(element('small',evidence.path+' · '+evidence.detail));
    list.append(item);
  }
  panel.append(list,action('Remove from map',() => {
    projects = projects.filter(p => p.id !== selected);
    selected = null;
    update();
    if (!projects.length) fit();
  },'remove'));
}

function render() {
  const query = normalizeQuery($('search').value);
  renderSearch(query);
  $('projects').replaceChildren();
  $('projects').hidden = Boolean(query);
  $('nodes').replaceChildren();
  detailLayers.length = 0;
  $('project-count').textContent = projects.length;
  $('empty').hidden = Boolean(projects.length || guidedJourney);
  $('export').disabled = !projects.length && !journeys.length;
  for (const id of ['export-svg','export-view']) $(id).disabled = !projects.length && !guidedJourney;
  const locked = Boolean(currentSpace().locked);
  $('lock-layout').textContent = locked ? 'Unlock positions' : 'Lock positions';
  $('lock-layout').setAttribute('aria-pressed',String(locked));
  $('layout').disabled = locked;
  world.classList.toggle('positions-locked',locked);
  $('sample').hidden = Boolean(projects.length);
  const neighbors = focus ? neighborhood() : null;
  $('focus').disabled = !selected;
  $('focus').setAttribute('aria-pressed',String(focus));
  $('explore').hidden = !projects.length && !journeys.length && $('codex-panel').hidden && $('zpm-open').hidden;
  for (const project of projects) {
    const matches = !query || searchMatches.some(match => match.project === project);
    if (!query) {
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
    card.title = project.name+' · '+project.files+' files analyzed';
    const title = element('span',undefined,'project-title');
    title.append(element('small','Project'),element('strong',project.name),element('small',project.files+' files analyzed'));
    card.append(orb,title);
    clusterDetails(cluster,project);
    cluster.append(card);
    $('nodes').append(cluster);
  }
  inspector();
  drawEdges();
  applyDetailDensity();
}

function update() {
  clearRoute();
  selectedEdge = null;
  edges = connections(projects);
  syncRoutes();
  syncWorkspaceControls();
  render();
  $('status').value = `${projects.length} folders · ${visibleEdges().length} links`;
  save();
}

async function ingest(groups) {
  if (!groups.length) { $('status').value = 'Choose or drop a folder containing files.'; return; }
  $('status').value = 'Analyzing folders…';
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
  if (analyzed.every(p => !p.files)) $('status').value = 'No supported manifests, code, or documents found in the folders you added.';
}

async function runImport(read) {
  if (importing) return;
  importing = true;
  syncWorkspaceControls();
  $('status').value = 'Reading folders…';
  try { await ingest(await read()); }
  catch { $('status').value = 'Could not read the folders. Try the folder picker.'; }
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

function touchPoint(event) {
  const box = canvas.getBoundingClientRect();
  return {x:event.clientX-box.left,y:event.clientY-box.top};
}

function pinchGeometry() {
  const [a,b] = [...touches.values()];
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.hypot(a.x-b.x,a.y-b.y)};
}

canvas.addEventListener('pointerdown',event => {
  if (event.button !== 0 || event.target.closest('.controls,.empty,.edge')) return;
  if (event.pointerType === 'touch') {
    touches.set(event.pointerId,touchPoint(event));
    if (touches.size >= 2) {
      pinch = pinchGeometry();
      pointer = null;
      canvas.setPointerCapture(event.pointerId);
      return;
    }
  }
  if (pointer) return;
  const card = event.target.closest('.node,.detail-node,.journey-virtual');
  const virtual = card?.classList.contains('journey-virtual');
  const cluster = card?.closest('.project-cluster');
  const project = cluster && projects.find(p => p.id === cluster.querySelector('.node').dataset.id);
  const satellite = card?.classList.contains('detail-node');
  if ((satellite || virtual) && currentSpace().locked) return;
  pointer = {id:event.pointerId,x:event.clientX,y:event.clientY,
    project:currentSpace().locked ? null : project, card, cluster, satellite, virtual, moved:false,
    startX: satellite || virtual ? card.offsetLeft : project && !currentSpace().locked ? project.x : view.x,
    startY: satellite || virtual ? card.offsetTop : project && !currentSpace().locked ? project.y : view.y};
});
canvas.addEventListener('pointermove',event => {
  if (touches.has(event.pointerId)) {
    touches.set(event.pointerId,touchPoint(event));
    if (pinch && touches.size >= 2) {
      const next = pinchGeometry();
      if (pinch.distance > 0) {
        zoom(next.distance/pinch.distance,pinch.x,pinch.y);
        view.x += next.x-pinch.x;
        view.y += next.y-pinch.y;
        applyView();
      }
      pinch = next;
      return;
    }
  }
  if (!pointer || pointer.id !== event.pointerId) return;
  const dx = event.clientX-pointer.x;
  const dy = event.clientY-pointer.y;
  if (!pointer.moved && Math.hypot(dx,dy) < 5) return;
  if (!pointer.moved) canvas.setPointerCapture(event.pointerId);
  pointer.moved = true;
  canvas.classList.add('panning');
  if (pointer.project || pointer.virtual) {
    const x = pointer.startX+dx/view.scale;
    const y = pointer.startY+dy/view.scale;
    if (pointer.virtual) {
      (currentSpace().journeyPositions ??= {})[pointer.card.dataset.journeyKey] = {x,y};
    } else if (pointer.satellite) {
      const key = pointer.card.dataset.detailKey;
      (pointer.project.detailPositions ??= {})[key] = {x,y};
      pointer.card.style.left = x+'px';
      pointer.card.style.top = y+'px';
      for (const edge of pointer.cluster.querySelectorAll('.detail-links line')) {
        const endpoint = edge.dataset.detail === key ? 2 : edge.dataset.parent === key ? 1 : 0;
        if (!endpoint) continue;
        edge.setAttribute('x'+endpoint,x);
        edge.setAttribute('y'+endpoint,y);
        edge.nextElementSibling.setAttribute('x',(Number(edge.getAttribute('x1'))+Number(edge.getAttribute('x2')))/2);
        edge.nextElementSibling.setAttribute('y',(Number(edge.getAttribute('y1'))+Number(edge.getAttribute('y2')))/2-5);
      }
    } else {
      Object.assign(pointer.project,{x,y});
      position(pointer.cluster,pointer.project);
    }
    drawEdges();
    applyDetailDensity();
  } else {
    pinnedDetail = null;
    view.x = pointer.startX+dx;
    view.y = pointer.startY+dy;
    applyView();
  }
});
function finishPointer(event) {
  touches.delete(event.pointerId);
  if (touches.size < 2) pinch = null;
  if (!pointer || pointer.id !== event.pointerId) return;
  if (pointer.moved) {
    save();
    if (pointer.satellite) render();
  } else if (!pointer.card && event.type === 'pointerup') select(null);
  pointer = null;
  canvas.classList.remove('panning');
}
for (const event of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(event,finishPointer);
window.addEventListener('pointerup',finishPointer);
canvas.addEventListener('wheel',event => {
  if (!projects.length && !guidedJourney) return;
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const pixels = event.deltaY*(event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1);
  zoom(Math.exp(-Math.max(-120,Math.min(120,pixels))*.00075),event.clientX-rect.left,event.clientY-rect.top);
},{passive:false});
canvas.addEventListener('keydown',event => {
  if (event.key === 'Escape') { select(null); canvas.focus(); return; }
  if (event.target !== canvas) return;
  if (event.key === '+' || event.key === '=') zoom(zoomStep);
  else if (event.key === '-') zoom(1/zoomStep);
  else if (event.key === 'ArrowLeft') view.x += 40;
  else if (event.key === 'ArrowRight') view.x -= 40;
  else if (event.key === 'ArrowUp') view.y += 40;
  else if (event.key === 'ArrowDown') view.y -= 40;
  else return;
  event.preventDefault();
  applyView();
});
$('search').oninput = render;
$('search').addEventListener('keydown',event => {
  if (event.key === 'Enter' && searchMatches.length) {
    event.preventDefault();
    searchMatches[0].open();
  }
});
$('hypotheses').onchange = update;
$('focus').onclick = () => { focus = !focus; render(); };
$('lock-layout').onclick = () => {
  currentSpace().locked = !currentSpace().locked;
  render();
  save();
};
$('fullscreen').hidden = !document.fullscreenEnabled;
$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.querySelector('.workspace').requestFullscreen();
  } catch {
    $('status').value = 'Full screen is unavailable in this browser.';
  }
};
new ResizeObserver(applyDetailDensity).observe(canvas);
document.addEventListener('fullscreenchange',() => {
  $('fullscreen').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
});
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
  const lessons = projects.flatMap(project => {
    const details = projectDetails(project);
    return details.filter(item => item.kind === 'Technology').slice(0,8).flatMap(technology => {
      const concepts = details.filter(item => item.technology === technology.label && item.examples?.length);
      if (!concepts.length) return [];
      return [{
        id:JSON.stringify([project.id,'lesson',technology.label]),projectId:project.id,lesson:true,
        title:project.name+' · Learn '+technology.label,source:project.location ?? project.name,
        steps:concepts.slice(0,8).map(concept => {
          const example = concept.examples[0];
          return [technology.label,concept.label,'Explore the concept',example.note,example.path,example.code];
        })
      }];
    });
  });
  journeys = [...(currentSpace().codexJourneys ?? []),...projectJourneys(projects),...lessons];
  const codexProject = $('codex-project');
  const priorCodexProject = codexProject.value;
  codexProject.replaceChildren(...projects.map(project => new Option(project.name,project.id)),new Option('Journeys only',''));
  if (projects.some(project => project.id === priorCodexProject)) codexProject.value = priorCodexProject;
  else if (selected) codexProject.value = selected;
  const filter = $('route-project');
  const priorProject = filter.value;
  filter.replaceChildren(new Option('All projects',''),...projects.map(project => new Option(project.name,project.id)));
  filter.value = projects.some(project => project.id === priorProject) ? priorProject : '';
  syncJourneyChoices();
}

function syncJourneyChoices() {
  const project = $('route-project').value;
  const picker = $('guided-route');
  const previous = picker.value;
  const options = journeys.filter(journey => !project || journey.projectId === project).map(journey => {
    const option = element('option',journey.title);
    option.value = journey.id;
    return option;
  });
  if (projects.length > 1) {
    const custom = element('option','Between two projects');
    custom.value = '';
    options.push(custom);
  }
  picker.replaceChildren(...options);
  if (options.some(option => option.value === previous)) picker.value = previous;
  for (const button of ['route-play','route-step','route-prev']) $(button).disabled = !options.length;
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
  guidedJourney = null;
  $('inspector').classList.remove('has-journey');
  $('journey').hidden = true;
  svg.unpauseAnimations();
  playbackLabel('Play journey');
  $('route-status').value = '';
}

function showJourney(journey,index) {
  const opening = $('journey').hidden;
  guidedIndex = index;
  guidedJourney = journey;
  const [from,to,data,detail,evidence] = journey.steps[index];
  $('journey').hidden = false;
  $('inspector').classList.add('has-journey');
  if (opening) $('routes').open = false;
  $('journey-title').textContent = journey.title;
  $('journey-source').textContent = (journey.lesson ? 'Learning path · ' : journey.inferred ? 'Codex suggestion · ' : 'Documented journey · ')+journey.source;
  $('journey-transfer').textContent = `Step ${index+1} of ${journey.steps.length} · ${from} → ${to}`;
  $('journey-data').textContent = data;
  $('journey-detail').replaceChildren();
  if (detail) $('journey-detail').append(element('span',detail));
  if (evidence) $('journey-detail').append(element('small',evidence));
  const snippet = journey.steps[index][5];
  if (snippet) {
    const example = element('pre');
    example.append(element('code',snippet));
    $('journey-detail').append(example);
  }
  $('route-status').value = `Step ${index+1}/${journey.steps.length} · ${data}`;
  $('journey-steps').replaceChildren(...journey.steps.map(([sender,receiver,payload],step) => {
    const item = element('li');
    const button = action(undefined,() => {
      clearTimeout(routeTimer);
      routeTimer = undefined;
      svg.unpauseAnimations();
      playbackLabel('Resume');
      showJourney(journey,step);
      $('journey-steps').children[step].querySelector('button').focus();
    });
    button.append(element('strong',sender+' → '+receiver),element('small',payload));
    if (step === index) button.setAttribute('aria-current','step');
    item.append(button);
    return item;
  }));
  if (view.scale < zoomThreshold.structure) {
    view.scale = zoomThreshold.structure;
    applyView();
  }
  render();
  frameTransfer();
  if (opening) $('journey-play').focus({preventScroll:true});
}

function stepRoute(automatic,direction = 1) {
  svg.unpauseAnimations();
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
      $('route-status').value = 'No directed path between these projects in the current view.';
      playbackLabel('Play journey');
      return;
    }
  }
  routeIndex = (routeIndex+direction+route.length)%route.length;
  const edge = route[routeIndex];
  selectedDetail = null;
  selectedEdge = edge;
  const name = id => projects.find(project => project.id === id).name;
  $('route-status').value = `Step ${routeIndex+1}/${route.length} · ${name(edge.from)} to ${name(edge.to)} · ${relationLabel(edge)} · ${edge.evidence[0].path}`;
  render();
  scheduleRoute(automatic,routeIndex,route.length);
}

function scheduleRoute(automatic,index,count) {
  if (automatic && index+1 < count) {
    playbackLabel('Pause');
    routeTimer = setTimeout(() => stepRoute(true),3000/Number($('route-speed').value));
  } else {
    routeTimer = undefined;
    playbackLabel('Play journey');
  }
}

$('route-play').onclick = () => {
  if (routeTimer !== undefined) {
    clearTimeout(routeTimer);
    routeTimer = undefined;
    svg.pauseAnimations();
    playbackLabel('Resume');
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
$('route-project').onchange = () => {
  syncJourneyChoices();
  resetRouteView();
  if ($('route-start').value !== $('route-project').value && $('route-project').value) $('route-start').value = $('route-project').value;
};
$('route-speed').onchange = () => {
  if (routeTimer !== undefined) {
    clearTimeout(routeTimer);
    routeTimer = setTimeout(() => stepRoute(true),3000/Number($('route-speed').value));
  }
  drawEdges();
};
$('route-start').onchange = resetRouteView;
$('route-end').onchange = resetRouteView;
$('minus').onclick = () => zoom(1/zoomStep);
$('plus').onclick = () => zoom(zoomStep);
$('fit').onclick = fit;
$('sample').onclick = () => runImport(async () => {
  const file = (path,content) => ({path,file:new File([content],path)});
  return [
    {name:'orbit-ui',files:[file('package.json','{"name":"@orbit/ui","dependencies":{"@orbit/core":"workspace:*"}}')]},
    {name:'orbit-core',files:[file('package.json','{"name":"@orbit/core"}'),file('src/generate.ts','// Builds documentation from a generation request.\nexport function generateDocs(request: {title: string}) {\n  return {markdown: "# " + request.title};\n}'),file('README.md','# Orbit Core\n[Guide](../orbit-docs/README.md)\n\n```mermaid\nflowchart LR\nui[orbit-ui] -->|Generation request| core[orbit-core]\ncore -->|Generated documentation| docs[orbit-docs]\n```')]},
    {name:'orbit-docs',files:[file('README.md','# Orbit guide')]}
  ];
});
function downloadFile(filename,type,content) {
  const url = URL.createObjectURL(new Blob([content],{type}));
  const link = element('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
  $('export-menu').open = false;
}

function exportMap(full) {
  const depth = world.dataset.depth;
  const focused = focus;
  if (full) {
    focus = false;
    world.classList.add('export-all');
    world.dataset.depth = 'details';
    drawEdges();
  }
  try {
    const origin = world.getBoundingClientRect();
    const camera = canvas.getBoundingClientRect();
    const drawing = svgNode('svg',{xmlns:svg.namespaceURI,role:'img','aria-label':'Atlas project map'});
    drawing.append(svgNode('title',{}));
    drawing.firstChild.textContent = currentSpace().name;
    const coords = rect => [(rect.left-origin.left)/view.scale,(rect.top-origin.top)/view.scale,rect.width/view.scale,rect.height/view.scale];
    const visible = node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden';
    const cards = [...world.querySelectorAll('.project-orb,.project-title,.detail-node,.journey-virtual')].filter(visible);
    const geometry = cards.map(card => coords(card.getBoundingClientRect()));
    const left = full && geometry.length ? Math.min(...geometry.map(([x]) => x))-35 : (camera.left-origin.left)/view.scale;
    const top = full && geometry.length ? Math.min(...geometry.map(([,y]) => y))-35 : (camera.top-origin.top)/view.scale;
    let w = full && geometry.length ? Math.max(...geometry.map(([x,,width]) => x+width))-left+35 : camera.width/view.scale;
    let h = full && geometry.length ? Math.max(...geometry.map(([,y,,height]) => y+height))-top+35 : camera.height/view.scale;
    const background = svgNode('rect',{x:left,y:top,fill:'#080a10'});
    drawing.append(background,svg.querySelector('defs').cloneNode(true));
    for (const halo of world.querySelectorAll('.project-halo')) {
      const [x,y,width,height] = coords(halo.getBoundingClientRect());
      const hue = getComputedStyle(halo).getPropertyValue('--cluster-color').trim();
      drawing.append(svgNode('ellipse',{cx:x+width/2,cy:y+height/2,rx:width/2,ry:height/2,fill:hue,'fill-opacity':'.05',stroke:hue,'stroke-opacity':'.35'}));
    }
    const addText = (value,x,y,size,color) => {
      const text = svgNode('text',{x,y,fill:color,'text-anchor':'middle','font-size':size,'font-family':'system-ui, sans-serif'});
      text.textContent = value;
      drawing.append(text);
    };
    for (const node of world.querySelectorAll('.edge-line,#journey-lines path')) {
      const path = svgNode('path',{d:node.getAttribute('d'),fill:'none',stroke:getComputedStyle(node).stroke,'stroke-width':getComputedStyle(node).strokeWidth,'marker-end':node.getAttribute('marker-end')});
      const dash = getComputedStyle(node).strokeDasharray;
      if (dash !== 'none') path.setAttribute('stroke-dasharray',dash);
      drawing.append(path);
    }
    for (const node of world.querySelectorAll('.edge-label')) {
      if (visible(node)) addText(node.textContent,node.getAttribute('x'),node.getAttribute('y'),12,'#d4ff24');
    }
    for (const link of world.querySelectorAll('.detail-links line')) {
      if (!visible(link)) continue;
      const cluster = link.closest('.project-cluster');
      const [x,y] = coords(cluster.getBoundingClientRect());
      drawing.append(svgNode('line',{x1:x+Number(link.getAttribute('x1')),y1:y+Number(link.getAttribute('y1')),x2:x+Number(link.getAttribute('x2')),y2:y+Number(link.getAttribute('y2')),stroke:getComputedStyle(link).stroke,'stroke-dasharray':'3 4','stroke-opacity':'.6'}));
    }
    cards.forEach((card,index) => {
      const [x,y,width,height] = geometry[index];
      const hue = getComputedStyle(card).getPropertyValue('--cluster-color').trim() || '#d4ff24';
      if (card.classList.contains('project-orb')) {
        drawing.append(svgNode('circle',{cx:x+width/2,cy:y+height/2,r:width/2,fill:'#192637',stroke:hue,'stroke-width':2}));
        return;
      }
      if (full || !card.classList.contains('project-title')) {
        drawing.append(svgNode('rect',{x,y,width,height,rx:5,fill:'#182132',stroke:hue}));
      }
      const label = card.querySelector('strong')?.textContent ?? card.textContent;
      addText(label.length > 23 ? label.slice(0,22)+'…' : label,x+width/2,y+height/2+4,card.classList.contains('project-title') ? 13 : 10,'#fafafa');
    });
    if (full) {
      const inventory = projects.flatMap(project => projectDetails(project)
        .filter(detail => detail.kind === 'Concept').map(detail => ({project,detail})));
      if (inventory.length) {
        w = Math.max(w,650);
        const columns = Math.max(2,Math.floor(w/325));
        const cell = w/columns;
        addText('Knowledge cards',left+w/2,top+h+24,18,'#d4ff24');
        inventory.forEach(({project,detail},index) => {
          const x = left+(index%columns)*cell+cell/2;
          const y = top+h+45+Math.floor(index/columns)*57;
          drawing.append(svgNode('rect',{x:x-cell/2+8,y,width:cell-16,height:49,rx:5,fill:'#182132',stroke:projectColor(project.name)}));
          addText((project.name+' / '+detail.technology+' / '+detail.label).slice(0,49),x,y+18,11,'#fafafa');
          addText(detail.source?.slice(0,55) ?? '',x,y+35,10,'#b3b5bb');
        });
        h += 50+Math.ceil(inventory.length/columns)*57;
      }
    }
    drawing.setAttribute('viewBox',`${left} ${top} ${w} ${h}`);
    drawing.setAttribute('width',Math.ceil(full ? w : camera.width));
    drawing.setAttribute('height',Math.ceil(full ? h : camera.height));
    background.setAttribute('width',w);
    background.setAttribute('height',h);
    downloadFile(full ? 'atlas-map.svg' : 'atlas-view.svg','image/svg+xml',new XMLSerializer().serializeToString(drawing));
  } finally {
    focus = focused;
    world.classList.remove('export-all');
    world.dataset.depth = depth;
    drawEdges();
    applyDetailDensity();
  }
}

$('export').onclick = () => downloadFile('atlas.json','application/json',JSON.stringify({version:1,workspace:currentSpace().name,projects,edges,journeys},null,2));
$('export-svg').onclick = () => exportMap(true);
$('export-view').onclick = () => exportMap(false);
if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
  fetch('/codex-status').then(response => response.ok ? response.json() : null).then(status => {
    if (!status) return;
    $('codex-panel').hidden = !status.enabled;
    configureZpm(status.zpm ?? []);
    render();
  }).catch(() => {});
}

$('analyze-codex').onclick = () => $('codex-documents').click();
$('codex-documents').onchange = async event => {
  const files = [...event.target.files];
  event.target.value = '';
  if (!files.length) return;
  if (files.length > 12 || files.reduce((total,file) => total+file.size,0) > 150000) {
    $('status').value = 'Select up to 12 documents, with a combined size of 150 KB or less.';
    return;
  }
  if (!window.confirm('Send these files to Codex to suggest concepts and data flows?\n\n'+files.map(file => file.name).join('\n'))) return;
  const workspace = currentSpace();
  const projectId = $('codex-project').value;
  $('analyze-codex').disabled = true;
  $('status').value = 'Codex is analyzing the documents…';
  try {
    const documents = Object.fromEntries(await Promise.all(files.map(async (file,index) => [`${index+1} ${file.name}`,await file.text()])));
    const response = await fetch('/codex-journeys',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(documents)});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    const project = workspace.projects.find(item => item.id === projectId);
    if (project) project.codexKnowledge = [...result.concepts,...(project.codexKnowledge ?? [])].slice(0,60);
    workspace.codexJourneys = [...result.journeys.map(journey => ({...journey,id:crypto.randomUUID(),projectId:project?.id,inferred:true})),...(workspace.codexJourneys ?? [])].slice(0,30);
    if (workspace === currentSpace()) {
      update();
      if (result.journeys.length) {
        $('route-project').value = project?.id ?? '';
        syncJourneyChoices();
        $('guided-route').value = workspace.codexJourneys[0].id;
        $('route-endpoints').hidden = true;
        $('routes').open = true;
      }
      const found = project ? result.concepts.length : 0;
      $('status').value = `Codex · ${found} sourced concepts · ${result.journeys.length} journeys`;
    } else save();
  } catch (error) {
    $('status').value = error.message || 'Could not analyze the documents.';
  } finally { $('analyze-codex').disabled = false; }
};

function configureZpm(config) {
  $('zpm-open').hidden = !config.length;
  if (!config.length) return;
  const dialog = $('zpm-dialog');
  const projectPicker = $('zpm-project');
  const memoryPicker = $('zpm-memory');
  const predicatePicker = $('zpm-predicate');
  const schemaButton = $('zpm-schema');
  const queryButton = $('zpm-query');
  const output = $('zpm-results');
  let busy = false;
  const clearResults = () => {
    predicatePicker.replaceChildren();
    predicatePicker.disabled = true;
    queryButton.disabled = true;
    output.replaceChildren();
    $('zpm-status').textContent = 'Read the schema of a temporary copy to choose a fact predicate.';
  };
  const setMemories = () => {
    const project = config.find(item => item.id === projectPicker.value);
    memoryPicker.replaceChildren(...project.memories.map(name => new Option(name,name)));
    clearResults();
  };
  projectPicker.replaceChildren(...config.map(item => new Option(item.name,item.id)));
  projectPicker.onchange = setMemories;
  memoryPicker.onchange = clearResults;
  setMemories();
  $('zpm-open').onclick = () => dialog.showModal();
  function showJson(label,value,open = false) {
    const disclosure = element('details');
    disclosure.open = open;
    disclosure.append(element('summary',label),element('pre',JSON.stringify(value,null,2)));
    output.append(disclosure);
  }
  function proofTree(proof,depth = 0) {
    if (!proof || typeof proof !== 'object' || depth > 4) return null;
    const label = proof.goal ?? proof.fact ?? proof.query;
    if (!label || typeof label !== 'string') return null;
    const item = element('li',label+(typeof proof.proven === 'boolean' ? (proof.proven ? ' · proven' : ' · unproven') : ''));
    const children = (Array.isArray(proof.children) ? proof.children : []).slice(0,25).map(child => proofTree(child,depth+1)).filter(Boolean);
    if (children.length) {
      const list = element('ul');
      list.append(...children);
      item.append(list);
    }
    return item;
  }
  async function read(predicate = '') {
    if (busy) return;
    busy = true;
    for (const control of [projectPicker,memoryPicker,schemaButton,predicatePicker,queryButton]) control.disabled = true;
    $('zpm-status').textContent = 'Reading a temporary ZPM copy…';
    try {
      const response = await fetch('/zpm-memory',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({project:projectPicker.value,memory:memoryPicker.value,predicate})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      predicatePicker.replaceChildren(...result.queries.map(item => new Option(item,item)));
      if (predicate) predicatePicker.value = predicate;
      output.replaceChildren();
      $('zpm-status').textContent = result.project+' / '+result.memory+' · Read from a temporary copy';
      if (result.solutions) {
        output.append(element('h3',result.goal),element('p',result.solutions.length+' solutions'+(result.possiblyTruncated ? ' · results may be limited' : '')));
        showJson('Bindings',result.solutions,true);
        const root = proofTree(result.proof);
        if (root) {
          const tree = element('ul');
          tree.append(root);
          output.append(element('h3','Proof tree'),tree);
        } else if (result.proof) showJson('Proof',result.proof);
        else if (result.proofError) output.append(element('p',result.proofError));
      }
      showJson('Knowledge schema',result.schema,!predicate);
    } catch (error) {
      $('zpm-status').textContent = error.message || 'ZPM request failed.';
    } finally {
      busy = false;
      for (const control of [projectPicker,memoryPicker,schemaButton]) control.disabled = false;
      predicatePicker.disabled = queryButton.disabled = !predicatePicker.options.length;
    }
  }
  schemaButton.onclick = () => read();
  queryButton.onclick = () => read(predicatePicker.value);
}

restoreWorkspace();
