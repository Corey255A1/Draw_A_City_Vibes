export type CameraProblem = 'insecure' | 'denied' | 'none' | 'busy';
export class CameraError extends Error {
  constructor(public problem: CameraProblem) { super(problem); }
}

/** One live camera at a time; every path that replaces or closes it stops its tracks. */
export class Camera {
  private stream: MediaStream | null = null;
  private facing: 'environment' | 'user' = 'environment';
  private deviceId: string | null = null;
  private generation = 0;

  constructor(private video: HTMLVideoElement) {}

  static get available(): boolean { return !!navigator.mediaDevices?.getUserMedia; }
  get running(): boolean { return !!this.stream; }

  async start(): Promise<void> {
    if (!Camera.available) throw new CameraError('insecure');
    const gen = ++this.generation;
    this.stopTracks();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(this.deviceId ? { deviceId: { exact: this.deviceId } } : { facingMode: { ideal: this.facing } }),
          width: { ideal: 3840 }, height: { ideal: 2160 },
        },
      });
    } catch (e) {
      const name = (e as DOMException).name;
      throw new CameraError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied'
        : name === 'NotReadableError' || name === 'AbortError' ? 'busy' : 'none');
    }
    // Closed or switched while the permission prompt was open.
    if (gen !== this.generation) { stream.getTracks().forEach((t) => t.stop()); return; }
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play().catch(() => {});
  }

  async count(): Promise<number> {
    return (await this.devices()).length;
  }

  private async devices(): Promise<MediaDeviceInfo[]> {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  }

  async next(): Promise<void> {
    const all = await this.devices();
    const now = this.stream?.getVideoTracks()[0]?.getSettings().deviceId;
    const i = all.findIndex((d) => d.deviceId === now);
    this.deviceId = all[(i + 1) % all.length]?.deviceId || null;
    if (!this.deviceId) this.facing = this.facing === 'user' ? 'environment' : 'user';
    await this.start();
  }

  private stopTracks(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  stop(): void {
    this.generation++;
    this.stopTracks();
  }
}
