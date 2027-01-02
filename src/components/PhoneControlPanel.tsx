import { useMemo, useState, type FormEvent } from 'react';
import {
  BatteryCharging,
  ExternalLink,
  Flashlight,
  FlashlightOff,
  Phone,
  Search,
  Settings,
  Smartphone,
  Vibrate,
  X,
} from 'lucide-react';
import {
  PHONE_APPS,
  PHONE_SETTINGS,
  getAppLaunchUrls,
  getBrowserBatteryStatus,
  getCustomPackageLaunchUrl,
  getSettingLaunchUrl,
  setBrowserTorch,
  triggerVibrate,
  type PhoneActionResult,
} from '../engine/phoneActions';

type PanelTab = 'apps' | 'settings' | 'device';

interface PhoneControlPanelProps {
  onActionResult: (action: PhoneActionResult) => void;
  onClose: () => void;
}

export function PhoneControlPanel({ onActionResult, onClose }: PhoneControlPanelProps) {
  const [tab, setTab] = useState<PanelTab>('apps');
  const [query, setQuery] = useState('');
  const [dialDraft, setDialDraft] = useState('');
  const [torchOn, setTorchOn] = useState(false);
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PHONE_APPS;
    return PHONE_APPS.filter(
      (app) =>
        app.label.toLowerCase().includes(q) ||
        app.pkg.toLowerCase().includes(q) ||
        app.category.toLowerCase().includes(q) ||
        app.aliases.some((alias) => alias.toLowerCase().includes(q))
    );
  }, [query]);

  const filteredSettings = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return PHONE_SETTINGS;
    return PHONE_SETTINGS.filter(
      (s) =>
        s.label.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.aliases.some((alias) => alias.toLowerCase().includes(q))
    );
  }, [query]);

  const handleTorch = async (nextOn: boolean) => {
    const res = await setBrowserTorch(nextOn);
    if (res.ok) setTorchOn(nextOn);
    setDeviceNotice(res.message);
    onActionResult({
      id: `torch_${Date.now()}`,
      kind: 'hardware',
      title: nextOn ? 'Flashlight On' : 'Flashlight Off',
      detail: res.message,
      status: res.ok ? 'done' : 'unsupported',
      timestamp: Date.now(),
    });
  };

  const handleBattery = async () => {
    const res = await getBrowserBatteryStatus();
    setDeviceNotice(res.message);
    onActionResult({
      id: `battery_${Date.now()}`,
      kind: 'hardware',
      title: res.ok ? `Battery: ${res.level}%` : 'Battery Status',
      detail: res.message,
      status: res.ok ? 'done' : 'unsupported',
      timestamp: Date.now(),
    });
  };

  const handleVibrate = () => {
    const res = triggerVibrate();
    setDeviceNotice(res.message);
  };

  const handleDialSubmit = (event: FormEvent) => {
    event.preventDefault();
    const digits = dialDraft.replace(/[^0-9+*#]/g, '');
    if (!digits) return;
    const url = `tel:${digits}`;
    window.location.href = url;
    onActionResult({
      id: `dial_${Date.now()}`,
      kind: 'dial',
      title: `Dial ${digits}`,
      detail: 'Opened phone dialer',
      launchUrl: url,
      status: 'ready',
      timestamp: Date.now(),
    });
  };

  const handleCustomOpen = () => {
    const clean = query.trim();
    if (!clean) return;
    const { launchUrl, fallbackUrl } = getCustomPackageLaunchUrl(clean);
    window.location.href = launchUrl;
    onActionResult({
      id: `custom_${Date.now()}`,
      kind: 'app',
      title: `Open ${clean}`,
      detail: 'Android package intent / Play Store fallback',
      launchUrl,
      fallbackUrl,
      status: 'ready',
      timestamp: Date.now(),
    });
  };

  return (
    <div
      className="mt-6 w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#18191B] p-4 shadow-2xl"
      role="region"
      aria-label="Phone apps and settings controls"
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div className="flex items-center gap-1 rounded-lg bg-[#131314] p-1">
          {(
            [
              { id: 'apps', label: 'Apps', icon: Smartphone },
              { id: 'settings', label: 'Settings', icon: Settings },
              { id: 'device', label: 'Hardware', icon: Flashlight },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setQuery('');
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#7B61FF]/20 text-[#EAE6FF]'
                    : 'text-[#8E8E93] hover:text-[#E3E3E3]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close phone controls"
          className="rounded-lg p-1.5 text-[#8E8E93] transition-colors hover:bg-white/[0.06] hover:text-[#E3E3E3]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {(tab === 'apps' || tab === 'settings') && (
        <div className="relative mt-3">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              tab === 'apps'
                ? 'Search app or Android package name...'
                : 'Search phone setting (Wi-Fi, hotspot, NFC...)'
            }
            className="w-full rounded-lg border border-white/[0.1] bg-[#131314] py-2 pl-9 pr-3 text-xs text-[#E3E3E3] placeholder-[#71717A] outline-none focus:border-[#7B61FF]"
          />
        </div>
      )}

      {tab === 'apps' && (
        <div className="mt-3 max-h-64 overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {filteredApps.map((app) => {
              const { launchUrl, fallbackUrl } = getAppLaunchUrls(app);
              return (
                <a
                  key={app.id}
                  href={launchUrl}
                  rel="noopener noreferrer"
                  onClick={() =>
                    onActionResult({
                      id: `app_${app.id}_${Date.now()}`,
                      kind: 'app',
                      title: `Open ${app.label}`,
                      detail: app.pkg,
                      launchUrl,
                      fallbackUrl,
                      status: 'ready',
                      timestamp: Date.now(),
                    })
                  }
                  className="group flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#131314] px-3 py-2 text-left transition-colors hover:border-[#7B61FF]/50 hover:bg-[#1E1F24]"
                >
                  <span className="truncate text-xs font-medium text-[#E3E3E3]">
                    {app.label}
                  </span>
                  <ExternalLink
                    className="h-3 w-3 shrink-0 text-[#52525B] transition-colors group-hover:text-[#A78BFA]"
                    aria-hidden="true"
                  />
                </a>
              );
            })}
          </div>

          {query.trim().length > 0 && filteredApps.length === 0 && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#131314] px-3 py-2.5">
              <span className="truncate text-xs text-[#A1A1AA]">
                Launch “{query.trim()}”
              </span>
              <button
                type="button"
                onClick={handleCustomOpen}
                className="shrink-0 rounded-md bg-[#7B61FF] px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-[#6D50F5]"
              >
                Open
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'settings' && (
        <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1">
          {filteredSettings.map((setting) => {
            const launchUrl = getSettingLaunchUrl(setting);
            return (
              <a
                key={setting.id}
                href={launchUrl}
                rel="noopener noreferrer"
                onClick={() =>
                  onActionResult({
                    id: `setting_${setting.id}_${Date.now()}`,
                    kind: 'setting',
                    title: `Open ${setting.label} Settings`,
                    detail: setting.description,
                    launchUrl,
                    status: 'ready',
                    timestamp: Date.now(),
                  })
                }
                className="group flex items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#131314] px-3 py-2 transition-colors hover:border-[#7B61FF]/50 hover:bg-[#1E1F24]"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-[#E3E3E3]">
                    {setting.label}
                  </p>
                  <p className="truncate text-[11px] text-[#71717A]">
                    {setting.description}
                  </p>
                </div>
                <ExternalLink
                  className="h-3.5 w-3.5 shrink-0 text-[#52525B] transition-colors group-hover:text-[#A78BFA]"
                  aria-hidden="true"
                />
              </a>
            );
          })}
          {filteredSettings.length === 0 && (
            <p className="py-6 text-center text-xs text-[#71717A]">
              No matching setting found.
            </p>
          )}
        </div>
      )}

      {tab === 'device' && (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleTorch(!torchOn)}
              className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors ${
                torchOn
                  ? 'border-[#7B61FF]/70 bg-[#7B61FF]/20 text-white'
                  : 'border-white/[0.08] bg-[#131314] text-[#E3E3E3] hover:border-white/[0.2]'
              }`}
            >
              {torchOn ? (
                <FlashlightOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Flashlight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {torchOn ? 'Flashlight Off' : 'Flashlight On'}
            </button>

            <button
              type="button"
              onClick={() => void handleBattery()}
              className="flex items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-[#131314] px-3 py-2.5 text-xs font-medium text-[#E3E3E3] transition-colors hover:border-white/[0.2]"
            >
              <BatteryCharging className="h-3.5 w-3.5" aria-hidden="true" />
              Check Battery
            </button>

            <button
              type="button"
              onClick={handleVibrate}
              className="flex items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-[#131314] px-3 py-2.5 text-xs font-medium text-[#E3E3E3] transition-colors hover:border-white/[0.2]"
            >
              <Vibrate className="h-3.5 w-3.5" aria-hidden="true" />
              Vibrate Phone
            </button>

            <a
              href={getSettingLaunchUrl(PHONE_SETTINGS[0])}
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-[#131314] px-3 py-2.5 text-xs font-medium text-[#E3E3E3] transition-colors hover:border-white/[0.2]"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              Wi-Fi Settings
            </a>
          </div>

          <form onSubmit={handleDialSubmit} className="flex items-center gap-2">
            <input
              type="tel"
              value={dialDraft}
              onChange={(e) => setDialDraft(e.target.value)}
              placeholder="Dial phone number..."
              className="flex-1 rounded-lg border border-white/[0.1] bg-[#131314] px-3 py-2 text-xs text-[#E3E3E3] placeholder-[#71717A] outline-none focus:border-[#7B61FF]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E3E3E3] px-3 py-2 text-xs font-medium text-[#131314] transition-colors hover:bg-white"
            >
              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
              Dial
            </button>
          </form>

          {deviceNotice && (
            <p className="rounded-lg border border-white/[0.08] bg-[#131314] px-3 py-2 text-[11px] leading-relaxed text-[#A1A1AA]">
              {deviceNotice}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
