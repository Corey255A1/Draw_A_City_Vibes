import type { Creation } from '../shared/types';
import type { Roster } from './Roster';
import { $, button, el, toast, VEHICLE_LABEL } from './dom';
import { forgetThumbnail, showThumbnail } from './thumbnail';

export class Gallery {
  private dialog = $<HTMLDialogElement>('#gallery');
  private grid = $('#gallery-grid');
  private cards = new Map<string, { root: HTMLElement; update(): void }>();

  constructor(private roster: Roster, private remove: (id: string) => Promise<void>) {
    $('#gallery-close').addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.dialog.close(); });
  }

  get isOpen() { return this.dialog.open; }

  open() {
    this.dialog.showModal();
    this.refresh();
  }

  refresh() {
    if (!this.dialog.open) return;
    const list = this.roster.creations;
    const keep = new Set(list.map((c) => c.id));
    for (const [id, card] of this.cards) {
      if (keep.has(id)) continue;
      if (card.root.contains(document.activeElement)) $('#gallery-close').focus();
      card.root.remove();
      this.cards.delete(id);
      forgetThumbnail(id);
    }
    list.forEach((c, i) => {
      let card = this.cards.get(c.id);
      if (!card) this.cards.set(c.id, (card = this.makeCard(c)));
      card.update();
      if (this.grid.children[i] !== card.root) this.grid.insertBefore(card.root, this.grid.children[i] ?? null);
    });
    $('#gallery-empty').hidden = list.length > 0;
    $('#gallery-count').textContent = list.length ? `${list.length} made so far` : '';
  }

  private makeCard(c: Creation) {
    const label = VEHICLE_LABEL[c.vehicle];
    const title = c.name || label;
    const img = el('img');
    img.alt = '';
    showThumbnail(img, c);
    const state = el('span', 'state');
    const actions = el('div', 'actions');
    let asking = false;

    const go = button('', 'btn small', () => { this.dialog.close(); this.roster.visit(c.id); });
    const del = button('Delete', 'btn small quiet', () => { asking = true; update(); no.focus(); });
    del.setAttribute('aria-label', `Delete ${title}`);
    const yes = button('Delete forever', 'btn small danger', () => {
      yes.disabled = no.disabled = true;
      this.remove(c.id).catch((e: Error) => {
        toast(e.message);
        yes.disabled = no.disabled = false;
        asking = false;
        update();
      });
    });
    const no = button('Keep it', 'btn small', () => { asking = false; update(); del.focus(); });

    let shown: boolean | undefined;
    const update = () => {
      const out = this.roster.isOut(c.id);
      const waiting = this.roster.isWaiting(c.id);
      state.textContent = waiting ? 'On its way' : out ? 'In the city' : 'Parked in the gallery';
      state.classList.toggle('out', out);
      go.textContent = out ? 'Follow' : 'Bring back';
      go.disabled = waiting;
      go.setAttribute('aria-label', `${go.textContent} ${title}`);
      if (shown !== asking) actions.replaceChildren(...(asking ? [yes, no] : [go, del]));
      shown = asking;
    };
    const root = el('li', 'card', el('div', 'picture', img), el('h3', '', title),
      el('p', '', c.name ? `${label}, ` : '', new Date(c.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })), state, actions);
    return { root, update };
  }
}
