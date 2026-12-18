'use strict';
const $ = (id) => document.getElementById(id);

async function api(path, body) {
  const res = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function showTab(name) {
  $('panel-link').hidden = name !== 'link';
  $('panel-manage').hidden = name !== 'manage';
  $('tab-link').classList.toggle('active', name === 'link');
  $('tab-manage').classList.toggle('active', name === 'manage');
}
$('tab-link').onclick = () => showTab('link');
$('tab-manage').onclick = () => showTab('manage');

api('/api/config').then((c) => {
  document.title = `${c.botName} · Link your WhatsApp`;
  $('key-row').hidden = !c.requiresAccessKey;
}).catch(() => {});

let pollTimer;
$('form-link').onsubmit = async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  $('link-error').textContent = '';
  btn.disabled = true;
  btn.textContent = 'Requesting code…';
  clearInterval(pollTimer);
  try {
    const number = $('number').value.replace(/\D/g, '');
    const out = await api('/api/pair', { number, accessKey: $('accessKey').value });
    $('code').textContent = out.code;
    $('token').textContent = out.token;
    $('result').hidden = false;
    $('link-status').className = 'status';
    $('link-status').textContent = 'Waiting for you to enter the code…';
    pollTimer = setInterval(async () => {
      try {
        const s = await api('/api/session/status', { number, token: out.token });
        if (s.status === 'open') {
          clearInterval(pollTimer);
          $('link-status').className = 'status ok';
          $('link-status').textContent = '✅ Connected! Send .menu to yourself on WhatsApp.';
        }
      } catch { clearInterval(pollTimer); $('link-status').textContent = 'Pairing expired. Request a new code.'; }
    }, 3000);
  } catch (err) {
    $('link-error').textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Get pairing code';
  }
};

$('copy').onclick = () => navigator.clipboard.writeText($('token').textContent).then(() => { $('copy').textContent = 'Copied ✓'; });

function creds() { return { number: $('m-number').value.replace(/\D/g, ''), token: $('m-token').value }; }
function renderStatus(s) {
  $('manage-info').hidden = false;
  const up = s.uptimeSeconds ? ` · up ${Math.floor(s.uptimeSeconds / 60)} min` : '';
  $('manage-status').textContent = `Status: ${s.status}${s.name ? ` · ${s.name}` : ''}${up}`;
}
$('form-manage').onsubmit = async (e) => {
  e.preventDefault();
  $('manage-error').textContent = '';
  try { renderStatus(await api('/api/session/status', creds())); } catch (err) { $('manage-info').hidden = true; $('manage-error').textContent = err.message; }
};
$('restart').onclick = async () => {
  $('manage-error').textContent = '';
  try { renderStatus(await api('/api/session/restart', creds())); } catch (err) { $('manage-error').textContent = err.message; }
};
$('logout').onclick = async () => {
  if (!window.confirm('Unlink this number and permanently delete its data on the server?')) return;
  try { await api('/api/session/logout', creds()); $('manage-info').hidden = true; $('manage-error').textContent = 'Session removed.'; } catch (err) { $('manage-error').textContent = err.message; }
};