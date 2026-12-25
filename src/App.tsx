import { useState } from 'react';
import { Download } from 'lucide-react';
import { PaoVpnPhonePreview } from './components/PaoVpnPhonePreview';
import { CodeExplorer } from './components/CodeExplorer';
import { ANDROID_PROJECT_FILES } from './data/androidProjectFiles';
import { buildZipBlob } from './utils/zipBuilder';

export default function App() {
  const [activeFilePath, setActiveFilePath] = useState<string>(
    'app/src/main/java/com/pao/v2raynet/service/PaoVpnService.kt'
  );
  const [mobilePane, setMobilePane] = useState<'preview' | 'code'>('preview');

  const handleSelectNavFile = (path: string) => {
    setActiveFilePath(path);
    setMobilePane('code');
  };

  const handleDownloadProjectZip = () => {
    const zipBlob = buildZipBlob(
      ANDROID_PROJECT_FILES.map((file) => ({
        path: file.path,
        content: file.content,
      }))
    );
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'PAO-V2Ray-NET-Android.zip';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#070A0E] text-slate-100 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="border-b border-[#1F2B38] bg-[#0B1015]/95 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-base font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0"
          >
            PAO READY NET
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
            <button
              type="button"
              onClick={() => setMobilePane('preview')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Interactive Preview
            </button>
            <button
              type="button"
              onClick={() =>
                handleSelectNavFile('app/src/main/java/com/pao/v2raynet/service/PaoVpnService.kt')
              }
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                activeFilePath.endsWith('PaoVpnService.kt') ? 'text-[#00E676]' : ''
              }`}
            >
              PaoVpnService.kt
            </button>
            <button
              type="button"
              onClick={() =>
                handleSelectNavFile('app/src/main/java/com/pao/v2raynet/core/ConfigGenerator.kt')
              }
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                activeFilePath.endsWith('ConfigGenerator.kt') ? 'text-[#00E676]' : ''
              }`}
            >
              ConfigGenerator.kt
            </button>
            <button
              type="button"
              onClick={() =>
                handleSelectNavFile('app/src/main/java/com/pao/v2raynet/data/ServerRepository.kt')
              }
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                activeFilePath.endsWith('ServerRepository.kt') ? 'text-[#00E676]' : ''
              }`}
            >
              ServerRepository.kt
            </button>
            <button
              type="button"
              onClick={() => handleSelectNavFile('.github/workflows/build-apk.yml')}
              className={`hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 ${
                activeFilePath.endsWith('build-apk.yml') ? 'text-[#00E676]' : ''
              }`}
            >
              build-apk.yml
            </button>
          </nav>

          <button
            type="button"
            onClick={handleDownloadProjectZip}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#00E676] text-[#0B1015] hover:bg-[#00E676]/90 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Project (.zip)</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        id="top"
        className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6"
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#1F2B38] pb-5">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-50 text-balance">
              Android VPN Tunneling Engine &amp; GitHub Actions APK Pipeline
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
              <span>AndroidLibXrayLite + JSch + libdnstt</span>
              <span aria-hidden="true">·</span>
              <span>VLESS / VMess / SS / SSH WS / SlowDNS</span>
              <span aria-hidden="true">·</span>
              <span>hev-socks5-tunnel (:10808)</span>
            </div>
          </div>

          {/* Mobile Pane Switcher */}
          <div className="flex lg:hidden items-center gap-1 p-1 rounded-lg bg-[#131B24] border border-[#1F2B38] self-start">
            <button
              type="button"
              onClick={() => setMobilePane('preview')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                mobilePane === 'preview'
                  ? 'bg-[#00E676] text-[#0B1015]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Device Preview
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('code')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                mobilePane === 'code'
                  ? 'bg-[#00E676] text-[#0B1015]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Project Files ({ANDROID_PROJECT_FILES.length})
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row items-stretch gap-8 flex-1">
          <section
            aria-label="Interactive Android Device Preview"
            className={`lg:w-[410px] shrink-0 flex flex-col items-center ${
              mobilePane === 'preview' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <PaoVpnPhonePreview />
          </section>

          <section
            aria-label="Android Project Source Code"
            className={`flex-1 min-w-0 flex flex-col ${
              mobilePane === 'code' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <CodeExplorer
              activeFilePath={activeFilePath}
              onSelectFile={setActiveFilePath}
            />
          </section>
        </div>
      </main>
    </div>
  );
}
