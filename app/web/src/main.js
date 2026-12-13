import { startAnalytics, trackEvent } from './analytics.js';
import { deletePhoto, getSharedPhoto, listPhotos, sharePhoto, uploadPhoto } from './api.js';
import { initAuth, signIn, signOut } from './auth.js';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const REFRESH_MS = 3000;
const $ = (id) => document.getElementById(id);
let refreshTimer;

const showMessage = (text) => {
  $('message').textContent = text;
  $('message').hidden = !text;
};

/** Runs an action with its button disabled and shows any error to the user. */
const withButton = async (button, action) => {
  button.disabled = true;
  showMessage('');
  try {
    await action();
  } catch (error) {
    console.error(error);
    showMessage(error.message);
  } finally {
    button.disabled = false;
  }
};

const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const share = async (photo) => {
  const { token } = await sharePhoto(photo.id);
  const link = `${location.origin}/?share=${encodeURIComponent(token)}`;
  trackEvent('share_photo');
  const copied = await navigator.clipboard.writeText(link).then(() => true, () => false);
  showMessage(copied ? 'Link copied. It works for 24 hours.' : `Link (works for 24 hours): ${link}`);
};

const remove = async (photo) => {
  await deletePhoto(photo.id);
  trackEvent('delete_photo');
  await refresh();
};

const photoCard = (photo) => {
  const button = (label, action) => {
    const node = element('button', { className: 'quiet', textContent: label });
    node.onclick = () => withButton(node, () => action(photo));
    return node;
  };
  const image = photo.thumbUrl
    ? element('a', { href: photo.photoUrl, target: '_blank', rel: 'noopener', className: 'frame' },
      element('img', { src: photo.thumbUrl, alt: photo.title, loading: 'lazy' }))
    : element('div', { className: 'frame', textContent: 'Creating thumbnail…' });
  return element('li', {}, image, element('div', { className: 'info' },
    element('strong', { textContent: photo.title }),
    element('div', { className: 'actions' }, button('Share', share), button('Delete', remove))));
};

const refresh = async () => {
  clearTimeout(refreshTimer);
  const photos = await listPhotos();
  $('photos').replaceChildren(...photos.map(photoCard));
  $('empty').hidden = photos.length > 0;
  if (photos.some((photo) => photo.status === 'processing')) {
    refreshTimer = setTimeout(() => refresh().catch((error) => showMessage(error.message)), REFRESH_MS);
  }
};

const upload = async () => {
  const file = $('file').files[0];
  if (file.size > MAX_FILE_BYTES) throw new Error('The image is larger than 10 MB');
  await uploadPhoto(file, $('title').value.trim());
  trackEvent('upload_photo', { file_type: file.type, size_kb: Math.round(file.size / 1024) });
  $('upload-form').reset();
  await refresh();
};

const showShared = async (token) => {
  const photo = await getSharedPhoto(token);
  $('shared-title').textContent = photo.title;
  $('shared-photo').src = photo.photoUrl;
  $('shared-photo').alt = photo.title;
  $('shared').hidden = false;
};

const start = async () => {
  startAnalytics();
  const shareToken = new URLSearchParams(location.search).get('share');
  if (shareToken) return showShared(shareToken);

  const { account, justSignedIn } = await initAuth();
  $('sign-in').onclick = () => withButton($('sign-in'), signIn);
  $('sign-out').onclick = () => withButton($('sign-out'), signOut);
  $('welcome').hidden = Boolean(account);
  if (!account) return undefined;

  if (justSignedIn) trackEvent('login', { method: 'entra_id' });
  $('user-name').textContent = account.name ?? account.username;
  $('account').hidden = false;
  $('gallery').hidden = false;
  $('upload-form').onsubmit = (event) => {
    event.preventDefault();
    withButton($('upload'), upload);
  };
  return refresh();
};

start().catch((error) => {
  console.error(error);
  showMessage(error.message);
});
