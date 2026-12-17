import { useCallback, useEffect, useMemo, useState } from 'react';
import { CHARACTERS, type CharacterDef } from './characters';
import { Landing, LogoSvg } from './components/Landing';
import { Studio } from './components/Studio';

type Route = 'home' | 'studio';
interface RouteInfo {
  route: Route;
  charId: string | null;
}

function parseHash(): RouteInfo {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const params = new URLSearchParams(queryPart || '');
  const route: Route = pathPart.split('/')[0] === 'studio' ? 'studio' : 'home';
  return { route, charId: params.get('c') };
}

const EXTRA_KEY = 'dw-extra-characters-v1';

function loadExtras(): CharacterDef[] {
  try {
    const raw = sessionStorage.getItem(EXTRA_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (c): c is CharacterDef =>
        c && typeof c.id === 'string' && typeof c.modelUrl === 'string' && typeof c.entry === 'string',
    );
  } catch {
    return [];
  }
}

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem('dw-theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  try {
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    // ignore
  }
  return 'light';
}

export default function App() {
  const [info, setInfo] = useState<RouteInfo>(() => parseHash());
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [extras, setExtras] = useState<CharacterDef[]>(() => loadExtras());
  const [activeId, setActiveId] = useState<string>(() => parseHash().charId || 'yan');

  const characters = useMemo(
    () => [...CHARACTERS, ...extras.filter((e) => !CHARACTERS.some((c) => c.id === e.id))],
    [extras],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    try {
      localStorage.setItem('dw-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    const onHash = () => {
      const next = parseHash();
      setInfo(next);
      if (next.route === 'studio' && next.charId) setActiveId(next.charId);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (info.route === 'studio') {
      const requested = info.charId && characters.find((c) => c.id === info.charId);
      if (requested && requested.id !== activeId) setActiveId(requested.id);
    }
  }, [info, characters, activeId]);

  const openStudio = useCallback((id: string) => {
    setActiveId(id);
    const target = `#/studio?c=${encodeURIComponent(id)}`;
    if (window.location.hash === target) {
      setInfo(parseHash());
      window.scrollTo({ top: 0 });
    } else {
      window.location.hash = target;
    }
  }, []);

  const selectCharacter = useCallback((id: string) => {
    setActiveId(id);
    setInfo((prev) => (prev.route === 'studio' ? { ...prev, charId: id } : prev));
    try {
      window.history.replaceState(null, '', `#/studio?c=${encodeURIComponent(id)}`);
    } catch {
      // ignore
    }
  }, []);

  const onCreated = useCallback(
    (def: CharacterDef, isNew: boolean) => {
      if (isNew) {
        setExtras((prev) => {
          const next = [...prev.filter((x) => x.id !== def.id), def];
          try {
            sessionStorage.setItem(EXTRA_KEY, JSON.stringify(next));
          } catch {
            // storage may be full; keep in memory only
          }
          return next;
        });
      }
      openStudio(def.id);
    },
    [openStudio],
  );

  const scrollToSection = (id: string) => {
    if (info.route !== 'home') {
      window.location.hash = '#/';
      window.setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 140);
    } else {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const goHome = () => {
    if (info.route !== 'home') window.location.hash = '#/';
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="app">
      <header className="site-header">
        <div className="container header-inner">
          <button type="button" className="brand" onClick={goHome} aria-label="织梦 DreamWeave 首页">
            <LogoSvg size={32} />
            <span className="brand-text">
              <b>织梦</b>
              <small>DreamWeave · Live2D AI</small>
            </span>
          </button>

          <nav className="site-nav" aria-label="主导航">
            <button type="button" onClick={goHome} className={info.route === 'home' ? 'is-active' : ''}>
              首页
            </button>
            <button type="button" onClick={() => scrollToSection('wardrobe')}>
              衣柜
            </button>
            <button type="button" onClick={() => scrollToSection('pipeline')}>
              制作管线
            </button>
            <button
              type="button"
              onClick={() => openStudio(activeId || 'yan')}
              className={info.route === 'studio' ? 'is-active' : ''}
              data-testid="nav-studio"
            >
              工作台
            </button>
            <button type="button" onClick={() => scrollToSection('faq')}>
              FAQ
            </button>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              aria-label={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
              title={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
              data-testid="theme-toggle"
            >
              {theme === 'light' ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.8 6.8 0 0 0 9.8 9.8Z"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="4.2" stroke="currentColor" strokeWidth="1.9" />
                  <path
                    d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M18.7 5.3 17 7M7 17l-1.7 1.7"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                  />
                </svg>
              )}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm header-cta"
              onClick={() => openStudio(activeId || 'yan')}
            >
              打开工作台
            </button>
          </div>
        </div>
      </header>

      <main>
        {info.route === 'studio' ? (
          <Studio characters={characters} activeId={activeId} onSelectCharacter={selectCharacter} />
        ) : (
          <Landing characters={characters} onOpenStudio={openStudio} onCreated={onCreated} />
        )}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div className="footer-brand">
            <div className="footer-logo">
              <LogoSvg size={28} />
              <b>织梦 DreamWeave</b>
            </div>
            <p>
              受 Sumus「Live2D AI」概念启发、独立设计与实现的模仿原型。没有使用其 logo、图片或文案，也不代表 Sumus 官方。
            </p>
          </div>
          <div className="footer-links">
            <button type="button" onClick={() => scrollToSection('wardrobe')}>角色衣柜</button>
            <button type="button" onClick={() => scrollToSection('pipeline')}>制作管线</button>
            <button type="button" onClick={() => scrollToSection('faq')}>常见问题</button>
            <button type="button" onClick={() => openStudio('yan')}>打开工作台</button>
          </div>
          <div className="footer-meta">
            <span>织梦 Live2D AI 原型 · 2026-12-17</span>
            <span>由妍（方妍的 AI 小伙伴）制作 · Cubism Core 5-r.4 · LumiMotion 本地草稿</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
