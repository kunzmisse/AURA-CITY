import { useEffect, useState } from 'react';
import { ArrowRight, Shield, CarFront, BriefcaseBusiness, Wallet, Users, Gamepad2, Menu, X, LogOut, UserRound, LockKeyhole, Activity, Ban, MessageSquareWarning } from 'lucide-react';
import CityGame from './components/CityGame';
import { isSupabaseConfigured, supabase, type PlayerProfile } from './lib/supabase';

type AuthMode = 'login' | 'signup';

export default function App() {
  const [session, setSession] = useState<any>(null);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [adminTab, setAdminTab] = useState('Vue générale');

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const loadProfile = async () => {
      if (!supabase || !session?.user) { setProfile(null); return; }
      const { data } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
      if (data) setProfile(data as PlayerProfile);
    };
    loadProfile();
  }, [session]);

  const submitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) { setMessage('La connexion Supabase sera active après configuration des variables Render.'); return; }
    setBusy(true); setMessage('');
    try {
      if (authMode === 'signup') {
        const { error } = await supabase.auth.signUp({
          email, password,
          options: { data: { username: username.trim() || email.split('@')[0] } }
        });
        if (error) throw error;
        setMessage('Compte créé ! Vérifie ta boîte mail si la confirmation est activée dans Supabase.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        setShowAuth(false);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Une erreur est survenue.');
    } finally { setBusy(false); }
  };

  const signOut = async () => { await supabase?.auth.signOut(); setPlaying(false); setProfile(null); };

  const isAdmin = profile?.role === 'admin';
  const displayName = profile?.username || session?.user?.email?.split('@')[0] || 'Visiteur';

  if (playing) return <CityGame onExit={() => setPlaying(false)} accessToken={session?.access_token ?? ''} username={displayName} />;

  return <div className="app">
    <header className="top-nav">
      <a className="brand" href="#home" aria-label="AURA RP accueil"><span className="brand-mark">A</span><span>AURA <b>RP</b><small>BY NEBULA STUDIO</small></span></a>
      <nav className={mobileMenu ? 'nav-links open' : 'nav-links'}>
        <a href="#univers" onClick={() => setMobileMenu(false)}>L'UNIVERS</a>
        <a href="#features" onClick={() => setMobileMenu(false)}>FONCTIONNALITÉS</a>
        <a href="#staff" onClick={() => setMobileMenu(false)}>STAFF</a>
      </nav>
      <div className="nav-actions">
        {session ? <><span className="nav-user"><UserRound size={15}/>{displayName}</span><button className="btn-ghost" onClick={signOut}><LogOut size={15}/> Sortir</button></> :
          <button className="btn-ghost" onClick={() => {setAuthMode('login');setShowAuth(true);}}>Connexion</button>}
        <button className="btn-primary nav-play" onClick={() => session ? setPlaying(true) : setShowAuth(true)}>JOUER <ArrowRight size={16}/></button>
      </div>
      <button className="menu-toggle" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Menu">{mobileMenu ? <X/> : <Menu/>}</button>
    </header>

    <main>
      <section className="hero" id="home">
        <div className="hero-overlay"/>
        <div className="hero-content">
          <div className="eyebrow"><span className="live-dot"/> UN MONDE. MILLE HISTOIRES.</div>
          <h1>TA VIE.<br/><em>TES RÈGLES.</em></h1>
          <p>Entre dans AURA RP, façonne ton histoire et écris ta propre légende dans une ville qui ne dort jamais.</p>
          <div className="hero-buttons">
            <button className="btn-primary btn-large" onClick={() => session ? setPlaying(true) : setShowAuth(true)}>ENTRER EN VILLE <ArrowRight size={18}/></button>
            <a className="btn-outline btn-large" href="#univers">DÉCOUVRIR AURA</a>
          </div>
          <div className="hero-meta"><span><i/> MONDE OUVERT</span><span><i/> ROLEPLAY</span><span><i/> COMMUNAUTÉ</span></div>
        </div>
        <div className="hero-side">AURA CITY <span>·</span> 001</div>
        <div className="hero-bottom"><span>BY NEBULA STUDIO</span><span>EXPLORE · ROLEPLAY · REPEAT</span></div>
      </section>

      <section className="stats-strip">
        <div><strong>01</strong><span>CRÉE TON HISTOIRE</span></div><div><strong>02</strong><span>CHOISIS TA VOIE</span></div><div><strong>03</strong><span>FAIS TA PLACE</span></div><div><strong>04</strong><span>VIS AURA RP</span></div>
      </section>

      <section className="section univers" id="univers">
        <div className="section-kicker">01 / L'UNIVERS</div>
        <div className="section-heading"><h2>UNE VILLE.<br/><em>INFINIES POSSIBILITÉS.</em></h2><p>Un terrain de jeu urbain où chaque décision construit ton aventure. Explore les rues et invente ton quotidien.</p></div>
        <div className="city-preview"><div className="preview-label"><span className="live-dot"/> AURA CITY — ZONE CENTRALE</div><div className="preview-caption"><b>LA VILLE T'ATTEND.</b><span>Ton histoire commence ici.</span></div></div>
      </section>

      <section className="section features" id="features">
        <div className="section-kicker">02 / TON QUOTIDIEN</div>
        <div className="section-heading"><h2>PRENDS LE<br/><em>CONTRÔLE.</em></h2><p>Des systèmes conçus pour faire vivre ton personnage et donner du sens à chaque rencontre.</p></div>
        <div className="feature-grid">
          <article><CarFront/><h3>VÉHICULES</h3><p>La conduite et les véhicules feront partie des prochaines évolutions du monde.</p></article>
          <article><BriefcaseBusiness/><h3>MÉTIERS</h3><p>Construis ta carrière et trouve ta place dans la ville.</p></article>
          <article><Wallet/><h3>ÉCONOMIE</h3><p>Un portefeuille et une progression liés à ton personnage.</p></article>
          <article><Users/><h3>COMMUNAUTÉ</h3><p>Un univers pensé pour accueillir les joueurs et le roleplay partagé.</p></article>
        </div>
      </section>

      <section className="join-section" id="staff">
        <div><div className="section-kicker">03 / REJOINS L'AVENTURE</div><h2>PRÊT À ÉCRIRE<br/><em>TON HISTOIRE ?</em></h2><p>Crée ton compte et découvre les premières rues d'AURA City.</p></div>
        <button className="btn-primary btn-large" onClick={() => setShowAuth(true)}>CRÉER MON COMPTE <ArrowRight/></button>
      </section>

      {isAdmin && <section className="admin-section">
        <div className="section-kicker">NEBULA STUDIO / STAFF</div><h2>ADMINISTRATION <em>AURA RP</em></h2>
        <div className="admin-layout"><aside>{['Vue générale','Joueurs','Modération','Signalements','Paramètres'].map(t=><button className={adminTab===t?'selected':''} key={t} onClick={()=>setAdminTab(t)}>{t}</button>)}</aside>
          <div className="admin-content"><div className="admin-welcome"><Shield/><div><b>{adminTab}</b><span>Console du personnel · Accès administrateur</span></div></div>
            <div className="admin-cards"><div><Users/><b>Gestion des joueurs</b><small>Les outils de gestion seront connectés aux tables staff.</small></div><div><Ban/><b>Sanctions</b><small>Historique et outils de modération à venir.</small></div><div><MessageSquareWarning/><b>Signalements</b><small>Suivi des signalements de la communauté.</small></div><div><Activity/><b>État du projet</b><small>Prototype ville 3D disponible.</small></div></div>
          </div>
        </div>
      </section>}
    </main>

    <footer><a className="brand" href="#home"><span className="brand-mark">A</span><span>AURA <b>RP</b><small>BY NEBULA STUDIO</small></span></a><span>© 2026 AURA RP — by Nebula Studio</span><span>UN UNIVERS, TA LÉGENDE.</span></footer>

    {showAuth && <div className="modal-backdrop" onMouseDown={e => {if(e.target===e.currentTarget)setShowAuth(false);}}>
      <div className="auth-modal"><button className="modal-close" onClick={()=>setShowAuth(false)}><X/></button><div className="section-kicker">BIENVENUE DANS AURA CITY</div><h2>{authMode==='signup'?'CRÉE TON':'HEUREUX DE TE'}<br/><em>{authMode==='signup'?'PERSONNAGE':'REVOIR'}</em></h2>
        <div className="auth-tabs"><button className={authMode==='signup'?'active':''} onClick={()=>{setAuthMode('signup');setMessage('');}}>INSCRIPTION</button><button className={authMode==='login'?'active':''} onClick={()=>{setAuthMode('login');setMessage('');}}>CONNEXION</button></div>
        <form onSubmit={submitAuth}>
          {authMode==='signup' && <label>PSEUDO EN JEU<input value={username} onChange={e=>setUsername(e.target.value)} placeholder="Ton pseudo" minLength={3} maxLength={20} required/></label>}
          <label>ADRESSE E-MAIL<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="toi@exemple.com" required/></label>
          <label>MOT DE PASSE<input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="8 caractères minimum" minLength={8} required/></label>
          <button className="btn-primary btn-large full" disabled={busy}>{busy?'PATIENTE...':authMode==='signup'?'CRÉER MON COMPTE':'ME CONNECTER'} <ArrowRight size={17}/></button>
        </form>
        {message && <p className="form-message">{message}</p>}
        {!isSupabaseConfigured && <p className="config-note"><LockKeyhole size={14}/> Authentification en attente de la configuration des variables Supabase.</p>}
        <small className="auth-foot">En continuant, tu acceptes les règles de la communauté AURA RP.</small>
      </div>
    </div>}
  </div>;
}