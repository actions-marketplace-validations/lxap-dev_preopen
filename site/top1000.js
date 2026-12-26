const LABELS = { editor: 'open it in an editor', agent: 'start an AI agent', install: 'install or build it', git: 'use git or the terminal', container: 'start the dev container' };
const $ = (id) => document.getElementById(id);
let repos = [], all = false;

function render() {
  const query = $('q').value.trim().toLowerCase(), found = repos.filter(([name]) => name.toLowerCase().includes(query)), shown = all ? found : found.slice(0, 25);
  $('count').textContent = `${found.length} of ${repos.length} repos${shown.length < found.length ? `, the first ${shown.length} are shown` : ''}`;
  $('more').hidden = shown.length === found.length;
  $('rows').replaceChildren(...shown.map(([name, stars, moments]) => {
    const row = document.createElement('tr'), link = document.createElement('a');
    link.href = `./#${name}`;
    link.textContent = name;
    row.insertCell().append(link);
    row.insertCell().textContent = stars.toLocaleString('en');
    row.insertCell().textContent = moments ? moments.split(' ').map((m) => LABELS[m]).join(', ') : 'Nothing found';
    return row;
  }));
}

$('q').oninput = render;
$('filter').onsubmit = (event) => event.preventDefault();
$('more').onclick = () => { all = true; render(); };
try {
  const res = await fetch('site/top1000.json');
  if (!res.ok) throw new Error(res.status);
  repos = await res.json();
  render();
} catch { $('count').textContent = 'The list could not be loaded. Reload the page to try again.'; }
