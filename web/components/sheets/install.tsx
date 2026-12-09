'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { Download, Share, SquarePlus, EllipsisVertical, Monitor, Ellipsis } from 'lucide-react';
import { Sheet } from '../sheet';
import { useUI } from '../ui-state';
import { AppleLogo, AndroidLogo } from '../icons';
import { isIOS } from '@/lib/api';

type Prompt = Event & { prompt(): void; userChoice: Promise<{ outcome: string }> };
type View = 'choice' | 'ios' | 'android' | 'computer';
const TITLES: Record<View, string> = {
  choice: 'Install TimeBridge', ios: 'Install on iPhone', android: 'Install on Android', computer: 'Install on your computer',
};
const OPTIONS = [
  ['ios', 'iPhone', AppleLogo],
  ['android', 'Android', AndroidLogo],
  ['computer', 'Computer', Monitor],
] as const;

type Browser = 'safari' | 'edge' | 'chrome' | 'firefox' | 'other';

const DESKTOP: { name: string; ids: Browser[]; body: ReactNode }[] = [
  {
    name: 'Chrome', ids: ['chrome'],
    body: (
      <>
        <p>Click the <strong className="text-ink">install</strong> icon <Download className="step-ico" aria-hidden="true" /> at the right end of the address bar, then <strong className="text-ink">Install</strong>.</p>
        <p className="mt-1">No icon? Open the menu <EllipsisVertical className="step-ico" aria-hidden="true" />, then <strong className="text-ink">Cast, save, and share</strong> → <strong className="text-ink">Install page as app</strong>.</p>
      </>
    ),
  },
  {
    name: 'Microsoft Edge', ids: ['edge'],
    body: (
      <>
        <p>Click the <strong className="text-ink">App available</strong> icon in the address bar, then <strong className="text-ink">Install</strong>.</p>
        <p className="mt-1">Or open the menu <Ellipsis className="step-ico" aria-hidden="true" />, then <strong className="text-ink">Apps</strong> → <strong className="text-ink">Install this site as an app</strong>.</p>
      </>
    ),
  },
  {
    name: 'Safari on a Mac', ids: ['safari'],
    body: <p>In the menu bar, choose <strong className="text-ink">File</strong> → <strong className="text-ink">Add to Dock</strong>, then <strong className="text-ink">Add</strong>. Needs macOS Sonoma or later.</p>,
  },
];
function browserName(): Browser {
  const ua = navigator.userAgent;
  if (/Edg\//.test(ua)) return 'edge';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Chrome\/|Chromium\//.test(ua)) return 'chrome';
  if (/Safari\//.test(ua)) return 'safari';
  return 'other';
}

export function InstallSheet({ prompt, onUsedPrompt }: { prompt: Prompt | null; onUsedPrompt(): void }) {
  const ui = useUI();
  const open = ui.sheet?.name === 'install';
  const [view, setView] = useState<View>('choice');
  const [device, setDevice] = useState<'ios' | 'android' | 'computer' | null>(null);
  const [browser, setBrowser] = useState<Browser>('other');

  useEffect(() => {
    if (!open) return;
    setView('choice');
    setDevice(isIOS() ? 'ios' : /Android/i.test(navigator.userAgent) ? 'android' : 'computer');
    setBrowser(browserName());
  }, [open]);

  const installNow = async () => {
    if (!prompt) return;
    prompt.prompt();
    const choice = await prompt.userChoice;
    onUsedPrompt();
    if (choice.outcome === 'accepted') ui.close();
  };
  const oneTap = prompt && <button type="button" className="btn btn-primary" onClick={installNow}><Download />Install now, one tap</button>;

  return (
    <Sheet open={open} title={TITLES[view]} onClose={ui.close} onBack={view === 'choice' ? undefined : () => setView('choice')}>
      {view === 'choice' && (
        <>
          <p className="text-sm muted">
            Install TimeBridge and it opens like a real app: full screen on a phone, in its own window on a computer.
            It works offline and can send reminders.
          </p>
          {oneTap}
          <div className="grid grid-cols-3 gap-3">
            {OPTIONS.map(([id, name, Logo]) => (
              <button key={id} type="button" onClick={() => setView(id)}
                className="flex min-h-[112px] flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-surface-2 p-3 transition hover:border-from hover:bg-surface-3">
                <Logo className="h-8 w-8 text-ink-2" />
                <span className="text-[0.9375rem] font-semibold">{name}</span>
                {device === id && <span className="badge">{id === 'computer' ? 'This one' : 'This phone'}</span>}
              </button>
            ))}
          </div>
        </>
      )}
      {view === 'ios' && (
        <ol className="steps">
          <li>Open this site in <strong>Safari</strong>. Installing only works from Safari.</li>
          <li>Tap the <strong>Share</strong> button <Share className="step-ico" aria-hidden="true" /> at the bottom of the screen.</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong> <SquarePlus className="step-ico" aria-hidden="true" />.</li>
          <li>Tap <strong>Add</strong> in the top-right corner.</li>
          <li>Done. TimeBridge is on your home screen like an app.</li>
        </ol>
      )}
      {view === 'android' && (
        <>
          {oneTap}
          <ol className="steps">
            <li>Open this site in <strong>Chrome</strong>.</li>
            <li>Tap the <strong>menu</strong> <EllipsisVertical className="step-ico" aria-hidden="true" /> at the top right.</li>
            <li>Tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li>
            <li>Confirm with <strong>Install</strong> (or <strong>Add</strong>).</li>
            <li>Done. TimeBridge is on your home screen like an app.</li>
          </ol>
        </>
      )}
      {view === 'computer' && (
        <>
          {oneTap}
          {/* Alternatives, not steps: one card per browser, the current browser first. */}
          {DESKTOP.slice().sort((a, b) => Number(b.ids.includes(browser)) - Number(a.ids.includes(browser))).map((d) => (
            <div key={d.name} className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-sm muted">
              <p className="mb-1 flex items-center gap-2 text-[0.9375rem] font-[650] text-ink">
                {d.name}
                {device === 'computer' && d.ids.includes(browser) && <span className="badge">Your browser</span>}
              </p>
              {d.body}
            </div>
          ))}
          {browser === 'firefox' && (
            <p className="text-sm muted">Firefox can’t install web apps on most computers. Open this site in Chrome, Edge or Safari to install it.</p>
          )}
          <p className="text-sm muted">
            TimeBridge then opens in its own window and appears in your Dock, taskbar or Start menu.
            On Windows, right-click its taskbar icon to jump straight to the Calendar or Settings.
          </p>
        </>
      )}
    </Sheet>
  );
}
