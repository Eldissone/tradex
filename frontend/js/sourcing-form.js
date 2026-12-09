import { api } from './api.js';

const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

export function setupSourcingForm(successText) {
  const form = document.getElementById('sourcingForm');
  const feedback = document.getElementById('sourcingSuccessMsg');
  if (!form) return;

  const showFeedback = (msg, isError = false) => {
    if (!feedback) return;
    feedback.textContent = msg;
    feedback.classList.add('visible');
    feedback.classList.toggle('error', isError);
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('clientName')?.value.trim() || '';
    const phone = document.getElementById('clientContact')?.value.trim() || '';
    const description = document.getElementById('productDesc')?.value.trim() || '';
    const fileInput = document.getElementById('sourcingImage');
    const file = fileInput?.files?.[0] || null;

    if (name.length < 2) return showFeedback('Indique o seu nome ou empresa.', true);
    if (phone.length < 6) return showFeedback('Indique um telefone ou WhatsApp válido.', true);
    if (!file && description.length < 5) {
      return showFeedback('Descreva o produto ou anexe uma imagem para cotação.', true);
    }
    if (file) {
      if (!ALLOWED.includes(file.type)) {
        return showFeedback('Formato de imagem não suportado. Use JPG, PNG ou WEBP.', true);
      }
      if (file.size > MAX_BYTES) {
        return showFeedback('A imagem excede 4 MB. Escolha uma mais leve.', true);
      }
    }

    const body = new FormData();
    body.append('name', name);
    body.append('phone', phone);
    if (description) body.append('description', description);
    if (file) body.append('image', file);

    const submitBtn = form.querySelector('button[type="submit"]');
    const originalLabel = submitBtn?.textContent;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'A enviar...';
    }

    try {
      const res = await api.productRequests.create(body);
      if (!res.ok) {
        return showFeedback(res.message || 'Não foi possível enviar a solicitação. Tente novamente.', true);
      }
      form.reset();
      showFeedback(
        successText || 'Solicitação registada com sucesso! A nossa equipa entrará em contacto com a cotação detalhada.',
        false
      );
      setTimeout(() => feedback?.classList.remove('visible'), 8000);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = originalLabel;
      }
    }
  });
}
