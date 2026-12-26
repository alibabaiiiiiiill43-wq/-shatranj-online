import express from "express";
import http from "http";
import cors from "cors";
import { Server } from "socket.io";
import { Chess } from "chess.js";
import { randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { readFileSync, writeFileSync, existsSync } from "fs";

const app=express(); app.use(cors({origin:process.env.CLIENT_ORIGIN?.split(",")||"*"})); app.use(express.json());
const server=http.createServer(app);
const io=new Server(server,{cors:{origin:process.env.CLIENT_ORIGIN?.split(",")||"*",methods:["GET","POST"]}});
const DB="./data.json";
let db={users:[],games:[]};
try{if(existsSync(DB)) db=JSON.parse(readFileSync(DB,"utf8"));}catch{db={users:[],games:[]};}
function persist(){writeFileSync(DB,JSON.stringify(db,null,2));}
function id(){return randomBytes(18).toString("hex");}
function hash(p,s){return scryptSync(p,s,64).toString("hex");}
function safeUser(u){return {id:u.id,username:u.username,rating:u.rating,games:u.games,wins:u.wins};}
function tokenUser(req){const t=(req.headers.authorization||"").replace(/^Bearer /,"");return db.users.find(u=>u.token===t);}
app.get("/health",(_q,r)=>r.json({ok:true}));
app.post("/api/register",(q,r)=>{
 const username=String(q.body.username||"").trim().slice(0,20),password=String(q.body.password||"");
 if(!/^[\p{L}\p{N}_-]{3,20}$/u.test(username)||password.length<6)return r.status(400).json({error:"نام کاربری باید ۳ تا ۲۰ نویسه و رمز حداقل ۶ نویسه باشد."});
 if(db.users.some(u=>u.username.toLowerCase()===username.toLowerCase()))return r.status(409).json({error:"این نام کاربری قبلاً ثبت شده است."});
 const salt=randomBytes(16).toString("hex"),u={id:id(),username,salt,password:hash(password,salt),token:id(),rating:1200,games:0,wins:0,created:Date.now()};
 db.users.push(u);persist();r.json({token:u.token,user:safeUser(u)});
});
app.post("/api/login",(q,r)=>{
 const username=String(q.body.username||"").trim(),password=String(q.body.password||"");
 const u=db.users.find(x=>x.username.toLowerCase()===username.toLowerCase());
 if(!u||!timingSafeEqual(Buffer.from(hash(password,u.salt)),Buffer.from(u.password)))return r.status(401).json({error:"نام کاربری یا رمز عبور اشتباه است."});
 u.token=id();persist();r.json({token:u.token,user:safeUser(u)});
});
app.get("/api/me",(q,r)=>{const u=tokenUser(q);if(!u)return r.status(401).json({error:"ابتدا وارد شوید."});r.json({user:safeUser(u)});});
app.get("/api/leaderboard",(_q,r)=>r.json(db.users.slice().sort((a,b)=>b.rating-a.rating).slice(0,50).map(safeUser)));
app.get("/api/history",(q,r)=>{const u=tokenUser(q);if(!u)return r.status(401).json({error:"ابتدا وارد شوید."});r.json(db.games.filter(g=>g.players?.includes(u.id)).slice(-30).reverse());});

const rooms=new Map(),queue=[];
const START=5*60*1000;
function code(){return randomBytes(3).toString("hex").toUpperCase();}
function emit(room){io.to(room.code).emit("game:state",state(room));}
function state(room){const c=room.chess;return {code:room.code,fen:c.fen(),pgn:c.pgn(),turn:c.turn(),players:{white:room.players.white?{name:room.players.white.name,connected:room.players.white.connected}:null,black:room.players.black?{name:room.players.black.name,connected:room.players.black.connected}:null},clocks:{...room.clocks},status:c.isCheckmate()?`مات! ${c.turn()==="w"?"سیاه":"سفید"} برنده شد`:c.isStalemate()?"مساوی؛ پات":c.isDraw()?"بازی مساوی شد":c.isCheck()?"کیش!":"بازی ادامه دارد",gameOver:c.isGameOver(),mode:room.mode,ratings:{white:room.players.white?.user?.rating||1200,black:room.players.black?.user?.rating||1200}};}
function stop(room){if(room.timer)clearInterval(room.timer);room.timer=null;}
function start(room){stop(room);if(room.chess.isGameOver())return;room.last=Date.now();room.timer=setInterval(()=>{const side=room.chess.turn()==="w"?"white":"black";room.clocks[side]-=Date.now()-room.last;room.last=Date.now();if(room.clocks[side]<=0){room.clocks[side]=0;stop(room);finish(room,side==="white"?"black":"white","time");}else io.to(room.code).emit("clock:update",room.clocks);},250);}
function saveGame(room,winner,reason){const players=[room.players.white?.user,room.players.black?.user];if(!players[0]&&!players[1])return;
 const rec={id:id(),date:Date.now(),players:players.map(u=>u?.id||null),names:[room.players.white?.name||"سفید",room.players.black?.name||"سیاه"],result:winner==="white"?"1-0":winner==="black"?"0-1":"½-½",reason,pgn:room.chess.pgn(),mode:room.mode};
 db.games.push(rec);
 if(players[0]&&players[1]){
  const a=players[0],b=players[1],score=winner==="white"?1:winner==="black"?0:.5;
  const expected=1/(1+10**((b.rating-a.rating)/400)),delta=Math.round(24*(score-expected));
  a.rating=Math.max(100, a.rating+delta);b.rating=Math.max(100,b.rating-delta);
  a.games++;b.games++;if(score===1)a.wins++;if(score===0)b.wins++;
 } else if(players[0]){players[0].games++;if(winner==="white")players[0].wins++;}
 persist();
}
function finish(room,winner,reason){stop(room);room.finished=true;saveGame(room,winner,reason);io.to(room.code).emit("game:state",{...state(room),gameOver:true,status:reason==="time"?(winner==="white"?"زمان سیاه تمام شد؛ سفید برنده شد":"زمان سفید تمام شد؛ سیاه برنده شد"):state(room).status});}
function createRoom(white,black,mode="online"){let c=code();while(rooms.has(c))c=code();const room={code:c,chess:new Chess(),players:{white,black},clocks:{white:START,black:START},timer:null,last:Date.now(),mode,finished:false,chat:[]};rooms.set(c,room);return room;}
function colorOf(room,s){if(room.players.white?.id===s.id)return"white";if(room.players.black?.id===s.id)return"black";return null;}
function attach(socket,room,color){socket.join(room.code);socket.data.room=room.code;socket.data.color=color;socket.emit("room:ready",{code:room.code,color,state:state(room)});emit(room);if(room.players.white&&room.players.black)start(room);}
function botMove(room){if(room.chess.isGameOver())return;const moves=room.chess.moves({verbose:true});if(!moves.length)return;
 const scored=moves.map(m=>({m,score:(m.captured?({p:1,n:3,b:3,r:5,q:9}[m.captured]||0)*1.5:0)+(m.san.includes("#")?1000:0)+(m.san.includes("+")?1.2:0)+Math.random()*.7}));
 scored.sort((a,b)=>b.score-a.score);room.chess.move(scored[0].m);emit(room);if(room.chess.isGameOver())finish(room,room.chess.turn()==="w"?"black":"white","checkmate");else start(room);
}
io.on("connection",s=>{
 s.on("room:create",({name,userId},cb=()=>{})=>{const user=db.users.find(u=>u.id===userId)||null;const room=createRoom({id:s.id,name:String(name||user?.username||"بازیکن").slice(0,20),connected:true,user},null);attach(s,room,"white");cb({ok:true,code:room.code,color:"white",state:state(room)});});
 s.on("room:join",({code:c,name,userId},cb=()=>{})=>{const room=rooms.get(String(c||"").toUpperCase());if(!room)return cb({ok:false,error:"اتاق پیدا نشد."});if(room.players.black)return cb({ok:false,error:"این اتاق دو بازیکن دارد."});const user=db.users.find(u=>u.id===userId)||null;room.players.black={id:s.id,name:String(name||user?.username||"بازیکن").slice(0,20),connected:true,user};attach(s,room,"black");cb({ok:true,code:room.code,color:"black",state:state(room)});});
 s.on("match:find",({name,userId},cb=()=>{})=>{const user=db.users.find(u=>u.id===userId)||null;const waiting=queue.findIndex(x=>x.socket.connected&&x.userId!==userId);if(waiting>=0){const other=queue.splice(waiting,1)[0];const room=createRoom({id:other.socket.id,name:other.name,connected:true,user:other.user},{id:s.id,name:String(name||user?.username||"بازیکن"),connected:true,user},"online");attach(other.socket,room,"white");attach(s,room,"black");cb({ok:true,code:room.code,color:"black"});}else{queue.push({socket:s,name:String(name||user?.username||"بازیکن"),user,userId});cb({ok:true,waiting:true});}});
 s.on("match:cancel",()=>{const i=queue.findIndex(x=>x.socket.id===s.id);if(i>=0)queue.splice(i,1);});
 s.on("game:ai",({name,userId},cb=()=>{})=>{const user=db.users.find(u=>u.id===userId)||null;const room=createRoom({id:s.id,name:String(name||user?.username||"بازیکن"),connected:true,user},{id:"ai-"+roomSafeId(),name:"شاه‌مات AI",connected:true,user:null},"ai");attach(s,room,"white");cb({ok:true,code:room.code,color:"white",state:state(room)});});
 s.on("game:move",({from,to,promotion},cb=()=>{})=>{const room=rooms.get(s.data.room);if(!room||room.finished)return cb({ok:false,error:"بازی فعال نیست."});const color=colorOf(room,s);if(!color||(room.chess.turn()==="w"?"white":"black")!==color)return cb({ok:false,error:"نوبت شما نیست."});try{room.chess.move({from,to,promotion:promotion||"q"});cb({ok:true});emit(room);if(room.chess.isGameOver())finish(room,room.chess.turn()==="w"?"black":"white","checkmate");else if(room.mode==="ai"&&room.chess.turn()==="b"){stop(room);setTimeout(()=>botMove(room),500);}else start(room);}catch{cb({ok:false,error:"حرکت غیرمجاز است."});}});
 s.on("chat:send",({text},cb=()=>{})=>{const room=rooms.get(s.data.room);if(!room)return cb({ok:false});const msg=String(text||"").trim().slice(0,300);if(!msg)return cb({ok:false});const color=colorOf(room,s),item={name:room.players[color]?.name||"بازیکن",color,text:msg,at:Date.now()};io.to(room.code).emit("chat:message",item);cb({ok:true});});
 s.on("game:restart",cb=>{const room=rooms.get(s.data.room);if(!room||!colorOf(room,s))return cb?.({ok:false});stop(room);room.chess=new Chess();room.clocks={white:START,black:START};room.finished=false;emit(room);if(room.players.black)start(room);cb?.({ok:true});});
 s.on("disconnect",()=>{const qi=queue.findIndex(x=>x.socket.id===s.id);if(qi>=0)queue.splice(qi,1);const room=rooms.get(s.data.room);if(room){const c=colorOf(room,s);if(c&&room.players[c])room.players[c].connected=false;emit(room);}});
});
function roomSafeId(){return randomBytes(4).toString("hex");}
server.listen(process.env.PORT||3001,()=>console.log("Chess server ready"));
