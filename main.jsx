import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import { Chess } from "chess.js";
import { Crown, Users, Copy, RotateCcw, Send, Swords, Wifi, Clock3 } from "lucide-react";
import "./style.css";

const SERVER = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";
const socket = io(SERVER, { autoConnect: true });
const glyph = { wk:"♔",wq:"♕",wr:"♖",wb:"♗",wn:"♘",wp:"♙",bk:"♚",bq:"♛",br:"♜",bb:"♝",bn:"♞",bp:"♟" };
const files = "abcdefgh";
function App() {
  const [name,setName] = useState(localStorage.getItem("chess-name") || "بازیکن");
  const [user,setUser] = useState(JSON.parse(localStorage.getItem("chess-user")||"null"));
  const [token,setToken] = useState(localStorage.getItem("chess-token")||"");
  const [authMode,setAuthMode] = useState("login");
  const [password,setPassword] = useState("");
  const [leaderboard,setLeaderboard] = useState([]);
  const [history,setHistory] = useState([]);
  const [showRanks,setShowRanks] = useState(false);
  const [showHistory,setShowHistory] = useState(false);
  const [searching,setSearching] = useState(false);
  const [nameInput,setNameInput] = useState(name);
  const [codeInput,setCodeInput] = useState("");
  const [room,setRoom] = useState("");
  const [color,setColor] = useState("");
  const [state,setState] = useState(null);
  const [selected,setSelected] = useState(null);
  const [moves,setMoves] = useState([]);
  const [chat,setChat] = useState([]);
  const [chatInput,setChatInput] = useState("");
  const [notice,setNotice] = useState("");
  const [busy,setBusy] = useState(false);
  const chess = useMemo(() => {
    try { return new Chess(state?.fen); } catch { return new Chess(); }
  }, [state?.fen]);
  const board = chess.board();
  const isMyTurn = state && color && (state.turn === "w" ? "white" : "black") === color;
  const [clock,setClock] = useState({white:300000,black:300000});
  useEffect(() => {
    socket.on("game:state", s => { setState(s); setClock(s.clocks); setSelected(null); setMoves([]); setRoom(s.code); });
    socket.on("room:ready", r=>{setRoom(r.code);setColor(r.color);setState(r.state);setClock(r.state.clocks);setSearching(false);setChat([]);setNotice("");history.replaceState(null,"",`?room=${r.code}`);});
    socket.on("clock:update", c => setClock(c));
    socket.on("chat:message", m => setChat(old => [...old,m].slice(-80)));
    socket.on("connect", () => setNotice(""));
    socket.on("disconnect", () => setNotice("ارتباط با سرور قطع شد؛ در حال تلاش برای اتصال مجدد…"));
    return () => { socket.off("game:state"); socket.off("room:ready"); socket.off("clock:update"); socket.off("chat:message"); socket.off("connect"); socket.off("disconnect"); };
  }, []);
  async function api(path, options={}) {
    const res=await fetch(`${SERVER}${path}`,{...options,headers:{"Content-Type":"application/json",...(token?{Authorization:`Bearer ${token}`} : {}),...(options.headers||{})}});
    const data=await res.json(); if(!res.ok) throw new Error(data.error||"خطا در ارتباط با سرور"); return data;
  }
  async function authenticate(e) {
    e?.preventDefault(); try {
      const data=await api(authMode==="register"?"/api/register":"/api/login",{method:"POST",body:JSON.stringify({username:nameInput,password})});
      setToken(data.token);setUser(data.user);setName(data.user.username);localStorage.setItem("chess-token",data.token);localStorage.setItem("chess-user",JSON.stringify(data.user));localStorage.setItem("chess-name",data.user.username);setNotice("ورود با موفقیت انجام شد.");setPassword("");
    } catch(err){setNotice(err.message);}
  }
  async function loadRanks(){try{setLeaderboard(await api("/api/leaderboard"));setShowRanks(true);}catch(e){setNotice(e.message);}}
  async function loadHistory(){try{setHistory(await api("/api/history"));setShowHistory(true);}catch(e){setNotice(e.message);}}
  function findMatch(){setSearching(true);socket.emit("match:find",{name:saveName(),userId:user?.id},res=>{});}
  function playAI(){socket.emit("game:ai",{name:saveName(),userId:user?.id},res=>{if(!res?.ok)setNotice("شروع بازی با هوش مصنوعی ممکن نشد.");});}
  function saveName() { const n = nameInput.trim().slice(0,20) || "بازیکن"; setName(n); localStorage.setItem("chess-name",n); return n; }
  function createRoom() {
    setBusy(true); socket.emit("room:create",{name:saveName(),userId:user?.id},res => {
      setBusy(false); if(!res?.ok) return setNotice("ساخت اتاق انجام نشد.");
      enter(res);
    });
  }
  function joinRoom() {
    setBusy(true); socket.emit("room:join",{code:codeInput.trim().toUpperCase(),name:saveName(),userId:user?.id},res => {
      setBusy(false); if(!res?.ok) return setNotice(res?.error || "ورود ناموفق بود.");
      enter(res);
    });
  }
  function enter(res) {
    setRoom(res.code); setColor(res.color); setState(res.state); setClock(res.state.clocks);
    setChat([]); setNotice(""); history.replaceState(null,"",`?room=${res.code}`);
  }
  useEffect(() => {
    const code = new URLSearchParams(location.search).get("room");
    if(code) setCodeInput(code);
  }, []);
  function selectSquare(r,c) {
    if(!state || !isMyTurn || state.gameOver || !state.players.black) return;
    const square = files[c] + (8-r);
    const piece = board[r][c];
    if(selected) {
      const legal = chess.moves({square:selected,verbose:true}).filter(m=>m.to===square);
      if(legal.length) {
        const move = legal[0];
        const promotion = move.flags.includes("p") ? "q" : undefined;
        socket.emit("game:move",{from:selected,to:square,promotion},res => {
          if(!res?.ok) setNotice(res?.error || "حرکت انجام نشد.");
        });
        setSelected(null); setMoves([]);
        return;
      }
    }
    if(piece && piece.color === state.turn) {
      setSelected(square);
      setMoves(chess.moves({square,verbose:true}).map(m=>m.to));
    } else { setSelected(null); setMoves([]); }
  }
  function sendChat(e) {
    e.preventDefault(); if(!chatInput.trim()) return;
    socket.emit("chat:send",{text:chatInput},res=>{if(res?.ok)setChatInput("");});
  }
  function copyInvite() {
    navigator.clipboard?.writeText(`${location.origin}?room=${room}`).then(()=>setNotice("لینک دعوت کپی شد.")).catch(()=>setNotice(`کد اتاق: ${room}`));
  }
  function restart() { socket.emit("game:restart",res=>{if(!res?.ok)setNotice("شروع مجدد ممکن نیست.");}); }
  const currentPlayer = state?.turn === "w" ? "white" : "black";
  const status = !state ? "برای شروع بازی یک اتاق بسازید یا به اتاق دوستتان بپیوندید." :
    !state.players.black ? "منتظر پیوستن حریف…" : state.status;
  function format(ms) { const s=Math.max(0,Math.ceil(ms/1000)); return `${String(Math.floor(s/60)).padStart(2,"0")}:${String(s%60).padStart(2,"0")}`; }
  return <div className="app">
    <header className="topbar"><div className="brand"><div className="brand-icon"><Crown size={24}/></div><div><b>شاه‌مات</b><small>شطرنج آنلاین</small></div></div><div className="online"><span className="pulse"/> بازی زنده <span className="divider">|</span><Wifi size={15}/> آنلاین</div></header>
    {!room ? <main className="lobby">
      <section className="hero"><div className="eyebrow"><Swords size={16}/> میدان نبرد ذهن‌ها</div><h1>حرکت بعدی،<br/><em>از آنِ توست.</em></h1><p>با دوستانت شطرنج بازی کن؛ یک اتاق بساز، لینک را بفرست و مسابقه را شروع کن.</p>
        <div className="hero-stats"><div><strong>♟</strong><span>بازی دونفره</span></div><div><strong>↗</strong><span>دعوت با لینک</span></div><div><strong>◷</strong><span>زمان‌سنج زنده</span></div></div></section>
      <section className="join-card">
        <div className="card-title"><Users size={20}/><h2>{user?`خوش آمدی، ${user.username}`:"حساب کاربری"}</h2></div>
        {!user ? <form onSubmit={authenticate}>
          <div className="auth-switch"><button type="button" className={authMode==="login"?"chosen":""} onClick={()=>setAuthMode("login")}>ورود</button><button type="button" className={authMode==="register"?"chosen":""} onClick={()=>setAuthMode("register")}>ثبت‌نام</button></div>
          <label>نام کاربری</label><input value={nameInput} onChange={e=>setNameInput(e.target.value)} maxLength={20} placeholder="حداقل ۳ نویسه"/>
          <label>رمز عبور</label><input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="حداقل ۶ نویسه"/>
          <button className="primary full" type="submit">{authMode==="register"?"ساخت حساب":"ورود به حساب"}</button>
        </form> : <div className="profile-strip"><b>♟ {user.username}</b><span>{user.rating} ELO</span><small>{user.games} بازی · {user.wins} برد</small><button onClick={()=>{localStorage.removeItem("chess-token");localStorage.removeItem("chess-user");setToken("");setUser(null);}}>خروج</button></div>}
        <div className="lobby-tools"><button onClick={loadRanks}>🏆 جدول رتبه‌بندی</button><button onClick={loadHistory}>📜 تاریخچه من</button></div>
        <div className="card-title"><Swords size={20}/><h2>شروع بازی</h2></div><Users size={20}/><h2>ورود به میدان</h2></div>
        <label>نام نمایشی</label><input value={nameInput} onChange={e=>setNameInput(e.target.value)} maxLength={20} placeholder="نام شما"/>
        <button className="primary full" disabled={busy} onClick={createRoom}>＋ ساخت اتاق خصوصی</button>
        <button className="secondary full" disabled={searching} onClick={findMatch}>{searching?"در جست‌وجوی حریف…":"⚔️ بازی سریع با حریف تصادفی"}</button>
        <button className="secondary full" onClick={playAI}>🤖 بازی با هوش مصنوعی</button>
        {searching&&<button className="text-button" onClick={()=>{socket.emit("match:cancel");setSearching(false);}}>لغو جست‌وجو</button>}
        <div className="or"><span>یا با کد دعوت</span></div>
        <label>کد اتاق</label><input dir="ltr" className="code-input" value={codeInput} onChange={e=>setCodeInput(e.target.value.toUpperCase())} maxLength={6} placeholder="مثلاً A3F91C"/>
        <button className="secondary full" disabled={busy || codeInput.trim().length<4} onClick={joinRoom}>ورود به اتاق <span>←</span></button>
        {notice && <p className="notice">{notice}</p>}
        <p className="fine">برای بازی آنلاین، هر دو بازیکن باید به سرور متصل باشند.</p>
      </section>
    </main> : <main className="game-layout">
      <section className="play-area">
        <div className="game-heading"><div><div className="eyebrow">اتاق بازی / {room}</div><h2>مسابقه دوستانه</h2></div><button className="icon-button" onClick={copyInvite} title="کپی لینک دعوت"><Copy size={18}/></button></div>
        <div className="player-row"><div className="avatar dark-avatar">♚</div><div className="player-info"><b>{state?.players[color==="white"?"black":"white"]?.name || "در انتظار حریف"}</b><small>{color==="white"?"بازیکن سیاه":"بازیکن سفید"}</small></div><div className={`clock ${currentPlayer===(color==="white"?"black":"white")?"active":""}`}>{format(clock[color==="white"?"black":"white"])}</div></div>
        <div className="board-frame"><div className="board">
          {board.map((row,r)=>row.map((piece,c)=>{
            const square=files[c]+(8-r), light=(r+c)%2===0, chosen=selected===square, target=moves.includes(square);
            return <button key={square} onClick={()=>selectSquare(r,c)} className={`square ${light?"light":"dark"} ${chosen?"selected":""} ${target?"target":""}`}>
              {c===0&&<span className="rank">{8-r}</span>}{r===7&&<span className="file">{files[c]}</span>}
              {piece && <span className={`piece ${piece.color==="w"?"white-piece":"black-piece"}`}>{glyph[piece.color+piece.type]}</span>}
            </button>;
          }))}
        </div></div>
        <div className="player-row bottom-player"><div className="avatar light-avatar">♔</div><div className="player-info"><b>{state?.players[color]?.name || name}</b><small>{color==="white"?"بازیکن سفید":"بازیکن سیاه"} · شما</small></div><div className={`clock ${currentPlayer===color?"active":""}`}>{format(clock[color])}</div></div>
        <div className="game-actions"><span className="status"><span className="status-dot"/>{status}</span><button className="secondary small" onClick={restart}><RotateCcw size={15}/> شروع مجدد</button></div>
        {notice && <div className="notice">{notice}</div>}
      </section>
      <aside className="side-panel">
        <div className="panel-tabs"><span className="tab-active">گفت‌وگو</span><span>اطلاعات بازی</span></div>
        <div className="room-invite"><div><small>کد دعوت بازی</small><b dir="ltr">{room}</b></div><button onClick={copyInvite}><Copy size={16}/> کپی لینک</button></div>
        <div className="chat-list">{chat.length===0?<div className="empty-chat"><span>♟</span><b>گفت‌وگو را شروع کنید</b><small>پیام‌های شما و حریفتان اینجا نمایش داده می‌شود.</small></div>:chat.map((m,i)=><div className={`message ${m.color===color?"mine":""}`} key={i}><b>{m.name}</b><p>{m.text}</p></div>)}</div>
        <form className="chat-form" onSubmit={sendChat}><input value={chatInput} onChange={e=>setChatInput(e.target.value)} placeholder="پیامی بنویسید…" maxLength={300}/><button className="send" aria-label="ارسال"><Send size={17}/></button></form>
        <div className="side-footer"><Clock3 size={15}/> زمان هر بازیکن: ۵ دقیقه</div>
      </aside>
    </main>}
    {(showRanks||showHistory)&&<div className="modal-backdrop" onClick={()=>{setShowRanks(false);setShowHistory(false);}}><div className="modal" onClick={e=>e.stopPropagation()}><button className="modal-close" onClick={()=>{setShowRanks(false);setShowHistory(false);}}>×</button><h2>{showRanks?"🏆 برترین بازیکنان":"📜 تاریخچه بازی‌ها"}</h2>{showRanks?leaderboard.map((u,i)=><div className="rank-row" key={u.id}><b>#{i+1} {u.username}</b><span>{u.rating} ELO</span></div>):history.length?history.map(g=><div className="rank-row" key={g.id}><b>{g.names?.join(" — ")}</b><span>{g.result} · {new Date(g.date).toLocaleDateString("fa-IR")}</span></div>):<p>هنوز بازی ذخیره‌شده‌ای ندارید.</p>}</div></div>}
    <footer>شاه‌مات <span>•</span> هر بازی، یک داستان تازه.</footer>
  </div>;
}
createRoot(document.getElementById("root")).render(<App/>);
