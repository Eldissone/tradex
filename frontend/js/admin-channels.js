// TradeX Global Trading - Backoffice: Configurações → canais de notificação (só ADMIN)
// Palavras-passe e tokens são só de escrita: a API nunca os devolve.
import { api, apiBaseUrl } from './api.js';
import { authStore } from './auth.js';

const $ = (id) => document.getElementById(id);
const fields = () => [...document.querySelectorAll('#formChannelSettings [data-channel]')];
let current = null; // último estado recebido da API

function feedback(msg, kind = '') {
  const fb = $('channelSettingsFeedback');
  if (!fb) return;
  fb.textContent = msg;
  fb.className = `proof-upload-feedback ${kind}`;
}

function note(input, text, error = false) {
  let el = input.parentElement.querySelector('.channel-field-note');
  if (!el) {
    el = document.createElement('small');
    el.className = 'channel-field-note';
    input.insertAdjacentElement('afterend', el);
  }
  el.textContent = text;
  el.classList.toggle('notif-error', error);
  el.hidden = !text;
}

function fill(data) {
  current = data;
  for (const input of fields()) {
    const info = data[input.dataset.channel];
    if (!info) continue;
    if (!input.dataset.hint) input.dataset.hint = input.placeholder;

    if (info.secret) {
      input.value = '';
      input.placeholder = info.set ? '•••••••• (deixe vazio para manter)' : input.dataset.hint;
      if (info.unreadable) note(input, 'Não foi possível ler o valor guardado: escreva-o de novo.', true);
      else note(input, info.source === 'ambiente' ? 'Definido nas variáveis de ambiente.' : info.source === 'backoffice' ? 'Guardado.' : '');
      removeButton(input, info.source === 'backoffice' || info.unreadable);
    } else {
      input.value = info.value;
      const fromEnv = info.source === 'ambiente';
      input.placeholder = fromEnv ? info.current : input.dataset.hint;
      note(input, fromEnv ? 'Em uso o valor das variáveis de ambiente.' : '');
    }
  }
}

// "Remover" apaga o segredo guardado (volta a valer o das variáveis de ambiente, se existir)
function removeButton(input, show) {
  const name = input.dataset.channel;
  let btn = document.querySelector(`#formChannelSettings [data-remove="${name}"]`);
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-outline-dark btn-xs channel-remove';
    btn.dataset.remove = name;
    btn.textContent = 'Remover';
    input.parentElement.insertAdjacentElement('afterend', btn);
  }
  btn.hidden = !show;
}

export async function renderChannelSettings() {
  const form = $('formChannelSettings');
  if (!form) return;
  const admin = authStore.getUser()?.role === 'ADMIN';
  form.hidden = !admin;
  if (!admin) return;
  $('channelWebhookUrl').textContent = `${apiBaseUrl.replace(/\/$/, '')}/webhooks/whatsapp`;
  const res = await api.admin.channels();
  if (!res.ok) {
    form.querySelector('.channel-save').disabled = true;
    return feedback(`Não foi possível ler os canais: ${res.message}`, 'error');
  }
  form.querySelector('.channel-save').disabled = false;
  fill(res.data.data);
}

async function save(values, clear, success) {
  const res = await api.admin.saveChannels({ values, clear });
  if (!res.ok) {
    feedback(res.message, 'error');
    return false;
  }
  fill(res.data.data);
  feedback(success, 'success');
  window.dispatchEvent(new CustomEvent('tradex:channels-changed'));
  return true;
}

export function bindChannelSettings() {
  const form = $('formChannelSettings');
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!current) return;
    // Só segue o que mudou (um segredo vazio mantém o actual)
    const values = {};
    for (const input of fields()) {
      const name = input.dataset.channel;
      const value = input.value.trim();
      if (current[name]?.secret ? value : value !== current[name]?.value) values[name] = value;
    }
    if (!Object.keys(values).length) return feedback('Não há alterações para guardar.', 'info');
    const lostPassword = 'SMTP_HOST' in values && !values.SMTP_PASS && current.SMTP_PASS?.source === 'backoffice';
    const btn = form.querySelector('.channel-save');
    btn.disabled = true;
    await save(values, [], lostPassword
      ? 'Guardado. Mudou o servidor SMTP: escreva de novo a palavra-passe.'
      : 'Guardado. Os próximos envios já usam estes valores.');
    btn.disabled = false;
  });

  form.addEventListener('click', async (e) => {
    const remove = e.target.closest('[data-remove]');
    if (remove) {
      if (!confirm('Remover o valor guardado? Os envios deste canal podem deixar de funcionar.')) return;
      await save({}, [remove.dataset.remove], 'Removido.');
    }
  });

  $('btnTestEmail')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    feedback('A enviar…', 'info');
    const res = await api.admin.testEmail();
    btn.disabled = false;
    feedback(res.ok ? `E-mail de teste enviado para ${res.data.data.to}.` : `Não foi enviado: ${res.message}`, res.ok ? 'success' : 'error');
  });
}
