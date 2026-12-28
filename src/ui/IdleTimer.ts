/** Calls onIdle after `ms` without touch(), and onWake at the first touch after that. */
export class IdleTimer {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private idle = false;

  constructor(private ms: number, private onIdle: () => void, private onWake: () => void) { this.touch(); }

  touch() {
    clearTimeout(this.timer);
    if (this.idle) { this.idle = false; this.onWake(); }
    this.timer = setTimeout(() => { this.idle = true; this.onIdle(); }, this.ms);
  }
}
