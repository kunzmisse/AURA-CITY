import { useEffect, useState } from 'react';
import { ArrowRight, Shield, CarFront, BriefcaseBusiness, Wallet, Users, Gamepad2, Menu, X, LogOut, UserRound, LockKeyhole, Activity, Ban, MessageSquareWarning } from 'lucide-react';
import CityGame from './components/CityGame';
import { adminRequest, type AdminOverview, type AdminPlayer, type AdminReport } from './lib/admin';
import { isSupabaseConfigured, supabase, type PlayerProfile } from './lib/supabase';

type AuthMode = 'login' | 'signup';
type SitePage = 'home' | 'world' | 'vehicles' | 'jobs' | 'inventory' | 'phone' | 'community' | 'admin';
type Character = { id: string; first_name: string; last_name: string; appearance: Record<string, unknown>; created_at: string };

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
  const [onlinePlayers, setOnlinePlayers] = useState(0);
  const [activePage, setActivePage] = useState<SitePage>('home');
  const [showAuth, setShowAuth] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [adminTab, setAdminTab] = useState('Vue générale');
  const [adminOverview, setAdminOverview] = useState<AdminOverview | null>(null);
  const [adminPlayers, setAdminPlayers] = useState<AdminPlayer[]>([]);
  const [adminReports, setAdminReports] = useState<AdminReport[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [moderationTarget, setModerationTarget] = useState('');
  const [moderationAction, setModerationAction] = useState('warn');
  const [moderationReason, setModerationReason] = useState('');
  const [adminNotice, setAdminNotice] = useState('');
  const [characters, setCharacters] = useState<Character[]>([]);
  const [selectedCharacter, setSelectedCharacter] = useState<Character | null>(null);
  const [showCharacter, setShowCharacter] = useState(false);
  const [characterLoading, setCharacterLoading] = useState(false);
  const [characterError, setCharacterError] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [characterGender, setCharacterGender] = useState('male');
  const [characterAge, setCharacterAge] = useState(25);
  const [skinTone, setSkinTone] = useState('#d7a47b');
  const [outfitColor, setOutfitColor] = useState('#168bff');
  const [outfitStyle, setOutfitStyle] = useState('streetwear');
  const [hairStyle, setHairStyle] = useState('short');
  const [hairColor, setHairColor] = useState('#29202a');
  const [pantsColor, setPantsColor] = useState('#26364d');
  const [shoeColor, setShoeColor] = useState('#111827');
  const isAdmin = profile?.role === 'admin';
  const displayName = profile?.username || session?.user?.email?.split('@')[0] || 'Visiteur';

  useEffect(() => {
    const configuredUrl = (import.meta.env.VITE_GAME_SERVER_URL as string | undefined) || 'ws://localhost:2567';
    let active = true;
    const loadOnline = async () => {
      try {
        const endpoint = new URL(configuredUrl);
        endpoint.protocol = endpoint.protocol === 'wss:' ? 'https:' : 'http:';
        endpoint.pathname = '/online';
        endpoint.search = '';
        const response = await fetch(endpoint.toString(), { cache: 'no-store' });
        if (!response.ok) return;
        const data = await response.json();
        if (active && Number.isFinite(Number(data.online))) setOnlinePlayers(Math.max(0, Number(data.online)));
      } catch { /* Le compteur reste à zéro si le serveur est indisponible. */ }
    };
    loadOnline();
    const timer = window.setInterval(loadOnline, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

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

  useEffect(() => {
    if (!isAdmin || !session?.access_token) return;
    let active = true;
    setAdminLoading(true);
    setAdminError('');
    const load = async () => {
      try {
        if (adminTab === 'Vue générale') {
          const data = await adminRequest<AdminOverview>(session, '/admin/overview');
          if (active) {
            if (!data || typeof data !== 'object') throw new Error('Réponse invalide du serveur pour la vue générale.');
            setAdminOverview(data);
          }
        } else if (adminTab === 'Joueurs' || adminTab === 'Modération') {
          const data = await adminRequest<AdminPlayer[]>(session, '/admin/players');
          if (active) {
            if (!Array.isArray(data)) throw new Error('Le serveur a renvoyé une liste de joueurs invalide. Vérifie la migration admin Supabase.');
            setAdminPlayers(data);
            if (!moderationTarget && data.length) setModerationTarget(data[0].id);
          }
        } else if (adminTab === 'Signalements') {
          const data = await adminRequest<AdminReport[]>(session, '/admin/reports');
          if (active) {
            if (!Array.isArray(data)) throw new Error('Le serveur a renvoyé une liste de signalements invalide. Vérifie la migration admin Supabase.');
            setAdminReports(data);
          }
        }
      } catch (error) {
        if (active) setAdminError(error instanceof Error ? error.message : 'Chargement administrateur impossible.');
      } finally {
        if (active) setAdminLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [isAdmin, session, adminTab]);

  const submitModeration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session?.access_token || !moderationTarget || moderationReason.trim().length < 3) return;
    setAdminLoading(true);
    setAdminError('');
    setAdminNotice('');
    try {
      await adminRequest(session, '/admin/moderation', 'POST', {
        targetUserId: moderationTarget,
        action: moderationAction,
        reason: moderationReason.trim()
      });
      setAdminNotice('Action enregistrée dans le journal de modération. Elle n’applique pas encore de blocage en jeu.');
      setModerationReason('');
      const data = await adminRequest<AdminOverview>(session, '/admin/overview');
      setAdminOverview(data);
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : 'Action impossible.');
    } finally {
      setAdminLoading(false);
    }
  };

  const updateReport = async (reportId: string, status: 'open' | 'reviewing' | 'closed') => {
    if (!session?.access_token) return;
    setAdminLoading(true);
    setAdminError('');
    try {
      await adminRequest(session, '/admin/reports/update', 'POST', { reportId, status });
      const data = await adminRequest<AdminReport[]>(session, '/admin/reports');
      setAdminReports(data);
      setAdminNotice('Statut du signalement mis à jour.');
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : 'Mise à jour impossible.');
    } finally {
      setAdminLoading(false);
    }
  };

  const openCharacterSelect = async () => {
    if (!supabase || !session?.user) { setShowAuth(true); return; }
    setCharacterLoading(true);
    setCharacterError('');
    try {
      const { data, error } = await supabase.from('characters')
        .select('id, first_name, last_name, appearance, created_at')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: true });
      if (error) throw error;
      const owned = (data || []) as Character[];
      setCharacters(owned);
      setSelectedCharacter(owned[0] || null);
      setShowCharacter(true);
    } catch (error) {
      setCharacterError(error instanceof Error ? error.message : 'Impossible de charger les personnages.');
      setShowCharacter(true);
    } finally {
      setCharacterLoading(false);
    }
  };

  const createCharacter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !session?.user) return;
    setCharacterLoading(true);
    setCharacterError('');
    try {
      const { data, error } = await supabase.from('characters').insert({
        user_id: session.user.id,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        appearance: { gender: characterGender, age: characterAge, skinTone, outfitColor, outfitStyle, hair: hairStyle, hairColor, pantsColor, shoeColor }
      }).select('id, first_name, last_name, appearance, created_at').single();
      if (error) throw error;
      const created = data as Character;
      setCharacters(previous => [...previous, created]);
      setSelectedCharacter(created);
      setFirstName('');
      setLastName('');
      setShowCharacter(false);
      setPlaying(true);
    } catch (error) {
      setCharacterError(error instanceof Error ? error.message : 'Création du personnage impossible.');
    } finally {
      setCharacterLoading(false);
    }
  };

  const enterWithCharacter = () => {
    if (!selectedCharacter) return;
    setShowCharacter(false);
    setPlaying(true);
  };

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

  const navigatePage = (page: SitePage) => { setActivePage(page); setMobileMenu(false); window.scrollTo({ top: 0, behavior: 'instant' }); };

  const signOut = async () => { await supabase?.auth.signOut(); setPlaying(false); setProfile(null); };

  if (playing) return <CityGame onExit={() => setPlaying(false)} accessToken={session?.access_token ?? ''} username={selectedCharacter ? selectedCharacter.first_name + ' ' + selectedCharacter.last_name : displayName} appearance={selectedCharacter?.appearance} />;

  return <div className="app">
    <header className="top-nav">
      <a className="brand" href="#home" aria-label="AURA RP accueil"><span className="brand-mark">A</span><span>AURA <b>RP</b><small>BY NEBULA STUDIO</small></span></a>
      <nav className={mobileMenu ? 'nav-links open' : 'nav-links'}>
        <button onClick={() => navigatePage('home')}>ACCUEIL</button>
        <button onClick={() => navigatePage('world')}>VILLE</button>
        <button onClick={() => navigatePage('vehicles')}>VÉHICULES</button>
        <button onClick={() => navigatePage('jobs')}>MÉTIERS</button>
        <button onClick={() => navigatePage('community')}>COMMUNAUTÉ</button>
        {isAdmin && <button onClick={() => navigatePage('admin')}>ADMINISTRATION</button>}
      </nav>
      <div className="nav-actions">
        {session && <span className="nav-user"><UserRound size={15} />{displayName}</span>}
        {session && isAdmin && <a className="btn-ghost admin-shortcut" href="#admin"><Shield size={15} /> ADMIN</a>}
        {session ? (
          <button className="btn-ghost" onClick={signOut}><LogOut size={15} /> Sortir</button>
        ) : (
          <button className="btn-ghost" onClick={() => { setAuthMode('login'); setShowAuth(true); }}>Connexion</button>
        )}
        <span className="nav-online" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: '#a8f0c2', whiteSpace: 'nowrap' }}>
          <i style={{ width: 7, height: 7, borderRadius: '50%', background: '#35d477', display: 'inline-block' }} /> {onlinePlayers} EN LIGNE
        </span>
        <button className="btn-primary nav-play" onClick={() => session ? openCharacterSelect() : setShowAuth(true)}>JOUER <ArrowRight size={16} /></button>
      </div>
      <button className="menu-toggle" onClick={() => setMobileMenu(!mobileMenu)} aria-label="Menu">{mobileMenu ? <X/> : <Menu/>}</button>
    </header>

    <main className={activePage === 'home' ? 'page-home' : 'page-' + activePage}>
      {activePage !== 'home' && activePage !== 'admin' && <section className="dedicated-page"><button className="page-back" onClick={() => navigatePage('home')}>← RETOUR À L’ACCUEIL</button><div className="section-kicker">AURA RP / ESPACE DÉDIÉ</div><h1>{activePage === 'world' ? 'AURA CITY · MONDE 3D' : activePage === 'vehicles' ? 'GARAGE & VÉHICULES' : activePage === 'jobs' ? 'MÉTIERS & MISSIONS' : activePage === 'inventory' ? 'INVENTAIRE & ÉQUIPEMENT' : activePage === 'phone' ? 'AURA PHONE' : 'COMMUNAUTÉ & CHAT'}</h1><p>{activePage === 'world' ? 'Explore les quartiers, rencontre les joueurs et entre dans le monde partagé.' : activePage === 'vehicles' ? 'Retrouve les véhicules et le garage. Les modèles et systèmes de conduite sont encore en développement.' : activePage === 'jobs' ? 'Découvre les carrières disponibles et les missions. Les missions seront jouables lorsque les services et la base de données seront configurés.' : activePage === 'inventory' ? 'Gère tes armes, vêtements et objets. L’inventaire complet et sa sauvegarde restent à développer.' : activePage === 'phone' ? 'Le téléphone regroupera les contacts, les messages, la banque, le GPS et les services de la ville.' : 'Retrouve les outils de communication AURA RP. Le chat écrit est en cours de connexion au serveur ; le chat vocal reste à intégrer.'}</p><div className="dedicated-actions"><button className="btn-primary" onClick={() => session ? openCharacterSelect() : setShowAuth(true)}>ACCÉDER AU JEU <ArrowRight/></button><button className="btn-ghost" onClick={() => navigatePage('home')}>RETOUR</button></div></section>}
      <section className="aura-showcase aura-dashboard" id="home" aria-label="Accueil AURA RP">
        <div className="dashboard-brand">
          <div className="dashboard-logo"><span>AURA RP</span><small>BY NEBULA STUDIO</small></div>
          <p>JOUE · ROLEPLAY · ÉVOLUE</p>
        </div>
        <div className="showcase-grid dashboard-grid">
          <article className="showcase-tile showcase-login">
            <div className="showcase-topline"><span>01 / ACCÈS AU SERVEUR</span><span className="showcase-tag">AURA CITY</span></div>
            <b className="tile-title">CONNEXION</b>
            <div className="auth-tile-tabs"><button type="button" className={authMode==='login'?'active':''} onClick={()=>setAuthMode('login')}>Connexion</button><button type="button" className={authMode==='signup'?'active':''} onClick={()=>setAuthMode('signup')}>Inscription</button></div>
            <form className="auth-tile-form" onSubmit={submitAuth}>
              {authMode==='signup' && <input value={username} onChange={e=>setUsername(e.target.value)} placeholder="Nom de joueur" aria-label="Nom de joueur" maxLength={24}/>}
              <input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Adresse e-mail" aria-label="Adresse e-mail" required/>
              <input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Mot de passe" aria-label="Mot de passe" minLength={6} required/>
              <button className="dashboard-primary" type="submit" disabled={busy}>{busy?'Chargement…':authMode==='login'?'SE CONNECTER':'CRÉER MON COMPTE'}</button>
              {message && <small className="auth-tile-message">{message}</small>}
            </form>
            {session && <small className="tile-note">Connecté : {displayName}</small>}
          </article>
          <article className="showcase-tile showcase-character dashboard-character">
            <div className="showcase-topline"><span>02 / IDENTITÉ</span><span className="showcase-tag">PERSONNALISATION</span></div>
            <div className="character-silhouette"><div className="avatar-head"/><div className="avatar-body"/><div className="avatar-legs"/></div>
            <div className="showcase-copy"><b>CRÉATION DE PERSONNAGE</b><small>Prénom, nom, sexe, âge, peau, coiffure et vêtements.</small><button onClick={()=>session?openCharacterSelect():setShowAuth(true)}>PERSONNALISER <ArrowRight size={14}/></button></div>
          </article>
          <article className="showcase-tile showcase-world dashboard-world"><div className="showcase-image"/><div className="showcase-topline"><span className="showcase-live"><i/> 03 / MONDE 3D</span><span>EXPLORATION</span></div><div className="showcase-copy"><b>ENTRE DANS AURA CITY</b><small>Explore la ville et rencontre les autres joueurs.</small><button onClick={()=>session?openCharacterSelect():setShowAuth(true)}>JOUER MAINTENANT <ArrowRight size={14}/></button></div></article>
          <article className="showcase-tile showcase-driving dashboard-clickable" onClick={() => navigatePage('vehicles')}><div className="showcase-image"/><div className="showcase-topline"><span>04 / VÉHICULES</span><span>GARAGE</span></div><div className="showcase-copy"><b>VÉHICULES & CONDUITE</b><small>Garage, sélection et conduite en ville.</small><span className="showcase-status">PROTOYPE JOUABLE · À AMÉLIORER</span></div></article>
          <article className="showcase-tile showcase-admin dashboard-clickable" onClick={() => isAdmin && navigatePage('admin')}><div className="showcase-topline"><span>05 / NEBULA STUDIO</span><Shield size={15}/></div><b className="tile-title">CONSOLE ADMIN</b><div className="mini-metrics"><div><small>JOUEURS</small><strong>{adminOverview?.players_total??'—'}</strong></div><div><small>REPORTS</small><strong>{adminOverview?.reports_open??'—'}</strong></div><div><small>BANS</small><strong>{adminOverview?.bans_total??'—'}</strong></div></div><small className="tile-note">{isAdmin?'Console staff disponible.':'Réservé au personnel autorisé.'}</small>{isAdmin&&<a href="#admin">OUVRIR LA CONSOLE <ArrowRight size={13}/></a>}</article>
          <article className="showcase-tile showcase-jobs dashboard-clickable" onClick={() => navigatePage('jobs')}><div className="showcase-topline"><span>06 / CARRIÈRES</span><BriefcaseBusiness size={15}/></div><b className="tile-title">MÉTIERS & MISSIONS</b><div className="job-preview"><span>🚓 <b>Police</b><small>Sécurité</small></span><span>🚑 <b>Médecin</b><small>Soins</small></span><span>📦 <b>Livreur</b><small>Livraisons</small></span><span>🚕 <b>Taxi</b><small>Transport</small></span></div><small className="tile-note">Carrières et missions professionnelles.</small></article>
          <article className="showcase-tile showcase-inventory dashboard-clickable" onClick={() => navigatePage('inventory')}><div className="showcase-topline"><span>07 / ÉQUIPEMENT</span><span>INVENTAIRE</span></div><b className="tile-title">SAC & OBJETS</b><div className="inventory-preview"><span>🔫</span><span>👕</span><span>🧰</span><span>💊</span><span>🎒</span><span>🔑</span></div><small className="tile-note">Armes, vêtements, objets et équipements.</small><button onClick={()=>session?openCharacterSelect():setShowAuth(true)}>ACCÉDER AU JEU <ArrowRight size={13}/></button></article>
          <article className="showcase-tile showcase-social dashboard-clickable" onClick={() => navigatePage('phone')}><div className="showcase-topline"><span>08 / AURA PHONE</span><MessageSquareWarning size={15}/></div><div className="phone-preview"><div className="phone-speaker"/><b>AURA PHONE</b><div className="phone-apps"><span>👥<small>Amis</small></span><span>💬<small>Chat</small></span><span>📍<small>GPS</small></span><span>🏦<small>Banque</small></span><span>🛍️<small>Boutique</small></span><span>⚙️<small>Options</small></span></div></div><div className="showcase-copy"><b>TÉLÉPHONE & COMMUNAUTÉ</b><small>Contacts, messages, appels et services.</small></div></article>
          <article className="showcase-tile showcase-voice dashboard-clickable" onClick={(event) => { if ((event.target as HTMLElement).closest('button')) return; navigatePage('community'); }}><div className="showcase-topline"><span>09 / COMMUNICATION</span><span>CHAT</span></div><b className="tile-title">CHAT ÉCRIT & VOCAL</b><div className="voice-preview"><span>💬</span><span>🎙️</span><span>👥</span></div><small className="tile-note">Messages et proximité entre joueurs. Le vocal reste à intégrer.</small><button onClick={()=>session?openCharacterSelect():setShowAuth(true)}>REJOINDRE LA VILLE <ArrowRight size={13}/></button></article>
          <article className="showcase-tile showcase-checklist"><div className="showcase-topline"><span>10 / AURA RP</span><span className="showcase-tag">NEBULA STUDIO</span></div><b className="tile-title">UN UNIVERS COMPLET</b><ul><li>Personnages personnalisables</li><li>Ville 3D et exploration</li><li>Véhicules et garage</li><li>Métiers et missions</li><li>Inventaire et vêtements</li><li>Téléphone et amis</li><li>Chat et administration</li></ul><small className="tile-note">Les fonctions affichées ne sont pas toutes encore opérationnelles.</small></article>
        </div>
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

      {isAdmin && <section className="admin-section" id="admin">
        <div className="section-kicker">NEBULA STUDIO / STAFF</div><h2>ADMINISTRATION <em>AURA RP</em></h2>
        <div className="admin-layout">
          <aside>{['Vue générale','Joueurs','Modération','Signalements','Paramètres'].map(t=><button className={adminTab===t?'selected':''} key={t} onClick={()=>{setAdminTab(t);setAdminNotice('');}}>{t}</button>)}</aside>
          <div className="admin-content">
            <div className="admin-welcome"><Shield/><div><b>{adminTab}</b><span>Console du personnel · Accès administrateur vérifié côté serveur</span></div></div>
            {adminLoading && <p className="admin-feedback">Chargement des données…</p>}
            {adminError && <p className="admin-feedback error">{adminError}</p>}
            {adminNotice && <p className="admin-feedback">{adminNotice}</p>}
            {adminTab === 'Vue générale' && <div className="admin-cards">
              <div><Users/><b>Comptes joueurs</b><strong>{adminOverview?.players_total ?? '—'}</strong><small>Profils enregistrés</small></div>
              <div><Activity/><b>Joueurs en ligne</b><strong>{onlinePlayers}</strong><small>Présence en temps réel · actualisation toutes les 10 secondes.</small></div>
              <div><MessageSquareWarning/><b>Signalements ouverts</b><strong>{adminOverview?.reports_open ?? '—'}</strong><small>{adminOverview?.reports_reviewing ?? 0} en cours d’examen</small></div>
              <div><Ban/><b>Sanctions de bannissement</b><strong>{adminOverview?.bans_total ?? '—'}</strong><small>Entrées du journal, pas des blocages actifs.</small></div>
            </div>}
            {adminTab === 'Joueurs' && <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Pseudo</th><th>E-mail</th><th>Rôle</th><th>Niveau</th><th>Argent</th><th>Métier</th></tr></thead><tbody>
              {adminPlayers.map(p=><tr key={p.id}><td>{p.username || 'Sans pseudo'}</td><td>{p.email}</td><td>{p.role}</td><td>{p.level ?? 1}</td><td>{p.cash ?? 0} $</td><td>{p.job || 'Aucun'}</td></tr>)}
              {!adminPlayers.length && !adminLoading && <tr><td colSpan={6}>Aucun joueur à afficher.</td></tr>}
            </tbody></table></div>}
            {adminTab === 'Modération' && <form className="admin-form" onSubmit={submitModeration}>
              <label>Joueur ciblé<select value={moderationTarget} onChange={e=>setModerationTarget(e.target.value)} required><option value="">Choisir un joueur</option>{adminPlayers.filter(p=>p.id!==session?.user?.id).map(p=><option key={p.id} value={p.id}>{p.username} — {p.email}</option>)}</select></label>
              <label>Action<select value={moderationAction} onChange={e=>setModerationAction(e.target.value)}><option value="warn">Avertissement</option><option value="kick">Expulsion (journalisée)</option><option value="ban">Bannissement (journalisé)</option><option value="unban">Débannissement (journalisé)</option></select></label>
              <label>Motif<textarea value={moderationReason} onChange={e=>setModerationReason(e.target.value)} minLength={3} maxLength={1000} required placeholder="Explique le motif de cette action…"/></label>
              <button className="btn-primary" disabled={adminLoading || !moderationTarget}>ENREGISTRER L’ACTION</button>
              <small>Attention : les actions sont inscrites dans l’historique. L’application effective des kicks et bannissements au serveur de jeu reste à développer.</small>
            </form>}
            {adminTab === 'Signalements' && <div className="admin-reports">
              {adminReports.map(report=><article key={report.id}><div><b>{report.category} · {report.status}</b><small>Par {report.reporter_username || 'Joueur'} · Cible : {report.target_username || report.target_user_id}</small><p>{report.description}</p></div><div className="admin-report-actions"><button onClick={()=>updateReport(report.id,'reviewing')}>En cours</button><button onClick={()=>updateReport(report.id,'closed')}>Clôturer</button></div></article>)}
              {!adminReports.length && !adminLoading && <p>Aucun signalement enregistré.</p>}
            </div>}
            {adminTab === 'Paramètres' && <p className="admin-feedback">Les paramètres serveur et les événements seront ajoutés dans une prochaine étape. Les données affichées ici proviennent des fonctions sécurisées Supabase.</p>}
          </div>
        </div>
      </section>}
    </main>

    <footer><a className="brand" href="#home"><span className="brand-mark">A</span><span>AURA <b>RP</b><small>BY NEBULA STUDIO</small></span></a><span>© 2026 AURA RP — by Nebula Studio</span><span>UN UNIVERS, TA LÉGENDE.</span></footer>

    {showCharacter && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setShowCharacter(false); }}>
      <div className="auth-modal character-modal">
        <button className="modal-close" onClick={() => setShowCharacter(false)}><X/></button>
        <div className="section-kicker">AURA CITY / PERSONNAGE</div>
        <h2>TON <em>IDENTITÉ</em></h2>
        {characterError && <p className="form-message">{characterError}</p>}
        {characters.length > 0 && <div className="character-list">
          <b>TES PERSONNAGES</b>
          {characters.map(character => <button type="button" key={character.id} className={selectedCharacter?.id === character.id ? 'character-choice active' : 'character-choice'} onClick={() => setSelectedCharacter(character)}>
            <span className="character-avatar" style={{ background: String(character.appearance?.outfitColor || '#168bff') }}>{character.first_name.slice(0,1).toUpperCase()}</span>
            <span><strong>{character.first_name} {character.last_name}</strong><small>Personnage sauvegardé</small></span>
            {selectedCharacter?.id === character.id && <Shield size={17}/>}
          </button>)}
          <button className="btn-primary btn-large full" onClick={enterWithCharacter}>ENTRER AVEC CE PERSONNAGE <ArrowRight/></button>
        </div>}
        <form onSubmit={createCharacter} className="character-create-form">
          <b>{characters.length ? 'OU CRÉER UN AUTRE PERSONNAGE' : 'CRÉER TON PREMIER PERSONNAGE'}</b>
          <label>PRÉNOM<input value={firstName} onChange={e=>setFirstName(e.target.value)} minLength={2} maxLength={32} placeholder="Ex. Alex" required/></label>
          <label>NOM<input value={lastName} onChange={e=>setLastName(e.target.value)} minLength={2} maxLength={32} placeholder="Ex. Martin" required/></label>
          <label>GENRE DU PERSONNAGE<select value={characterGender} onChange={e=>setCharacterGender(e.target.value)}><option value="male">Homme</option><option value="female">Femme</option></select></label>
          <label>ÂGE DU PERSONNAGE<select value={characterAge} onChange={e=>setCharacterAge(Number(e.target.value))}>{Array.from({length:63},(_,i)=>18+i).map(age=><option key={age} value={age}>{age} ans</option>)}</select></label>
          <label>TEINTE DE PEAU<select value={skinTone} onChange={e=>setSkinTone(e.target.value)}><option value="#f1c7a5">Clair</option><option value="#d7a47b">Méditerranéen</option><option value="#a96f4d">Mat</option><option value="#70452f">Foncé</option></select></label>
          <label>COIFFURE<select value={hairStyle} onChange={e=>setHairStyle(e.target.value)}><option value="short">Courte</option><option value="long">Longue</option><option value="curly">Bouclée</option><option value="shaved">Rasée</option></select></label>
          <label>COULEUR DES CHEVEUX<select value={hairColor} onChange={e=>setHairColor(e.target.value)}><option value="#29202a">Noir</option><option value="#70452f">Brun</option><option value="#c28a45">Blond</option><option value="#aeb6c4">Gris</option><option value="#b83245">Rouge</option></select></label>
          <label>STYLE VESTIMENTAIRE<select value={outfitStyle} onChange={e=>setOutfitStyle(e.target.value)}><option value="streetwear">Streetwear · hoodie oversize</option><option value="casual">Décontracté · sweat</option><option value="elegant">Élégant · costume</option><option value="jacket">Veste urbaine</option><option value="tshirt">T-shirt</option><option value="tracksuit">Survêtement</option></select></label>
          <label>COULEUR DE TENUE<select value={outfitColor} onChange={e=>setOutfitColor(e.target.value)}><option value="#168bff">Bleu AURA</option><option value="#222b3a">Noir</option><option value="#e7eaf0">Blanc</option><option value="#b83245">Rouge</option><option value="#25865a">Vert</option></select></label>
          <label>COULEUR DU PANTALON<select value={pantsColor} onChange={e=>setPantsColor(e.target.value)}><option value="#26364d">Jean bleu</option><option value="#171b25">Noir</option><option value="#7b756b">Beige</option><option value="#405b45">Vert kaki</option></select></label>
          <label>COULEUR DES CHAUSSURES<select value={shoeColor} onChange={e=>setShoeColor(e.target.value)}><option value="#111827">Noir</option><option value="#e7eaf0">Blanc</option><option value="#b83245">Rouge</option></select></label>
          <button className="btn-primary btn-large full" disabled={characterLoading}>{characterLoading ? 'ENREGISTREMENT…' : 'CRÉER ET ENTRER EN VILLE'} <ArrowRight/></button>
        </form>
      </div>
    </div>}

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