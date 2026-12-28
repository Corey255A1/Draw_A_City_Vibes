import { openScanner } from './scan/ScanUI';
import { openStore, type CreationStore } from './store/CreationStore';
import { $, VEHICLE_LABEL } from './ui/dom';
import './ui/style.css';

function message(title: string, text: string, action: string, onAction: () => void) {
  $('#message-title').textContent = title;
  $('#message-text').textContent = text;
  const b = $<HTMLButtonElement>('#message-action');
  b.textContent = action;
  b.onclick = onAction;
  $('#message').hidden = false;
  b.focus();
}

function scan(store: CreationStore) {
  $('#message').hidden = true;
  let sent = false;
  const scanner = openScanner({
    host: $('#scan-host'),
    onSend: async (r) => {
      const made = await store.add(r.vehicle, r.name, r.blob);
      const link = $<HTMLAnchorElement>('#message-drive');
      link.hidden = store.mode !== 'server';
      link.href = `drive.html#${made.id}`;
      sent = true;
      scanner.close();
      const who = r.name || `Your ${VEHICLE_LABEL[r.vehicle].toLowerCase()}`;
      $('#message-city').hidden = store.mode === 'server';
      message(
        store.mode === 'server' ? 'Look at the big screen!' : `${who} is ready!`,
        store.mode === 'server' ? `${who} is arriving in the city.` : 'Open the city to see it drive around.',
        'Scan another', () => scan(store),
      );
    },
    onClose: () => {
      if (sent) return;
      $('#message-city').hidden = false;
      message('Ready when you are', 'Point your camera at a colored-in sheet.', 'Start scanning', () => scan(store));
    },
  });
}

openStore().then(
  (store) => { document.body.dataset.ready = store.mode; scan(store); },
  (e: Error) => message('Cannot save creations', e.message, 'Try again', () => location.reload()),
);
