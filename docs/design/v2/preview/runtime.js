/* Only for these previews: draws the {{ holes }}, sc-for and sc-if of the design files. Do not copy into the app. */
class DCLogic {
  constructor(props) { this.props = props; }
  setState(patch) { this.state = { ...this.state, ...patch }; draw(); }
}
const look = (path, scope) => (path === 'true' ? true : path === 'false' ? false : path.split('.').reduce((o, k) => (o == null ? o : o[k]), scope));
const HOLE = /\{\{\s*(.*?)\s*\}\}/g;
const css = (o) => Object.entries(o).map(([k, v]) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()) + ':' + v).join(';');
function build(node, scope, out) {
  if (node.nodeType === 3) return void out.append(node.textContent.replace(HOLE, (_, p) => look(p, scope) ?? ''));
  if (node.nodeType !== 1) return;
  const tag = node.localName;
  const hole = (name) => look(node.getAttribute(name).replace(/[{}]/g, '').trim(), scope);
  if (tag === 'sc-if') { if (hole('value')) node.childNodes.forEach((c) => build(c, scope, out)); return; }
  if (tag === 'sc-for') { hole('list').forEach((it) => node.childNodes.forEach((c) => build(c, { ...scope, [node.getAttribute('as')]: it }, out))); return; }
  const el = node.cloneNode(false);
  const after = [];
  for (const { name, value } of [...node.attributes]) {
    if (!value.includes('{{')) continue;
    const whole = value.match(/^\{\{\s*([^}]*?)\s*\}\}$/);
    const v = whole ? look(whole[1], scope) : value.replace(HOLE, (_, p) => look(p, scope) ?? '');
    if (name.startsWith('on')) {
      el.removeAttribute(name);
      const type = name === 'onchange' && el.type === 'search' ? 'input' : name.slice(2);
      (el.does ??= {})[type] = v;
      el.addEventListener(type, (event) => el.does[type](event));
    } else if (name === 'value') after.push(() => (el.value = v));
    else if (name === 'checked') { el.removeAttribute(name); el.checked = !!v; }
    else el.setAttribute(name, name === 'style' && typeof v === 'object' ? css(v) : v);
  }
  node.childNodes.forEach((c) => build(c, scope, el));
  after.forEach((f) => f());
  out.append(el);
}
/* Changes the page in place, so CSS transitions run. */
function morph(old, now) {
  const a = [...old.childNodes];
  const b = [...now.childNodes];
  b.forEach((n, i) => {
    const o = a[i];
    if (!o) return void old.append(n);
    if (o.nodeName !== n.nodeName) return void o.replaceWith(n);
    if (o.nodeType === 3) { if (o.data !== n.data) o.data = n.data; return; }
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
    for (const { name, value } of [...n.attributes]) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
    if (n.does && !o.does) return void o.replaceWith(n);
    if (o.does) o.does = n.does ?? {};
    morph(o, n);
    if ('checked' in n) o.checked = n.checked;
    if ('value' in n && o.value !== n.value && o.localName !== 'li') o.value = n.value;
  });
  a.slice(b.length).forEach((o) => o.remove());
}
let app;
const PAGES = { Main: 'timeline', Projects: 'projects', Year: 'year', Interview: 'interview', Bullets: 'bullets', Reports: 'reports' };
function draw() {
  const root = document.getElementById('app');
  const typing = document.activeElement?.type === 'search';
  const next = document.createElement('div');
  document.getElementById('design').content.childNodes.forEach((n) => build(n, app.renderVals(), next));
  morph(root, next);
  root.querySelectorAll('a[href$=".dc.html"]').forEach((a) => {
    const [, light, name] = a.getAttribute('href').match(/^(Light)?(\w+)\.dc/);
    a.href = PAGES[name] + '.html' + (light ? '?light' : '');
  });
  if (typing) root.querySelector('[type=search]')?.focus();
}
addEventListener('DOMContentLoaded', () => { app = new Component({ light: location.search.includes('light') }); draw(); });
