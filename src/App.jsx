import { useCallback, useEffect, useRef, useState } from "react";
import { requestJson } from "./api";
import "./App.css";

const ROUND_OPTIONS = [3, 5, 7, 10];
const TIME_OPTIONS = [30, 60, 90, 120];
const COLORS = ["#111827", "#ef4444", "#f97316", "#eab308", "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899"];
const EMPTY_DRAWING = { strokes: [], version: 1 };

export default function App() {
  const [nickname, setNickname] = useState("Jamshid");
  const [joinCode, setJoinCode] = useState("");
  const [roomCode, setRoomCode] = useState(null);
  const [playerId, setPlayerId] = useState(null);
  const [state, setState] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [totalRounds, setTotalRounds] = useState(5);
  const [roundTime, setRoundTime] = useState(60);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [showConfetti, setShowConfetti] = useState(false);

  const fetchLeaderboard = useCallback(async () => {
    try {
      const data = await requestJson("/api/leaderboard");
      setLeaderboard(data.leaderboard ?? []);
    } catch {
      setLeaderboard([]);
    }
  }, []);

  useEffect(() => {
    const savedNickname = window.localStorage.getItem("drawGuess:nickname");
    const savedRoom = window.localStorage.getItem("drawGuess:roomCode");
    const savedPlayer = savedRoom ? window.localStorage.getItem(`drawGuess:player:${savedRoom}`) : null;

    if (savedNickname) {
      setNickname(savedNickname);
    }

    if (savedRoom && savedPlayer) {
      setRoomCode(savedRoom);
      setJoinCode(savedRoom);
      setPlayerId(savedPlayer);
    }

    void fetchLeaderboard();
  }, [fetchLeaderboard]);

  const loadState = useCallback(async () => {
    if (!roomCode || !playerId) {
      return;
    }

    try {
      const data = await requestJson(`/api/rooms/${roomCode}?playerId=${playerId}`);
      setState(data.state);
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Комната не найдена");
    }
  }, [playerId, roomCode]);

  useEffect(() => {
    if (!roomCode || !playerId) {
      return undefined;
    }

    void loadState();
    const timer = window.setInterval(() => {
      void loadState();
    }, 1000);

    return () => window.clearInterval(timer);
  }, [loadState, playerId, roomCode]);

  useEffect(() => {
    if (state?.room.status === "finished") {
      setShowConfetti(true);
      void fetchLeaderboard();
      const timeout = window.setTimeout(() => setShowConfetti(false), 6000);
      return () => window.clearTimeout(timeout);
    }

    return undefined;
  }, [fetchLeaderboard, state?.room.status]);

  const saveIdentity = (nextRoomCode, nextPlayerId, nextNickname = nickname) => {
    window.localStorage.setItem("drawGuess:nickname", nextNickname.trim() || "Игрок");
    window.localStorage.setItem("drawGuess:roomCode", nextRoomCode);
    window.localStorage.setItem(`drawGuess:player:${nextRoomCode}`, nextPlayerId);
    setRoomCode(nextRoomCode);
    setJoinCode(nextRoomCode);
    setPlayerId(nextPlayerId);
  };

  const createGameRoom = async () => {
    setLoading(true);
    setNotice("");

    try {
      const data = await requestJson("/api/rooms", {
        method: "POST",
        body: JSON.stringify({ nickname, totalRounds, roundTime }),
      });

      if (!data.roomCode || !data.playerId) {
        throw new Error("Не удалось создать комнату");
      }

      saveIdentity(data.roomCode, data.playerId);
      setState(data.state);
      setNotice(`Комната ${data.roomCode} создана`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Ошибка создания комнаты");
    } finally {
      setLoading(false);
    }
  };

  const joinGameRoom = async () => {
    const code = joinCode.trim().toUpperCase();
    setLoading(true);
    setNotice("");

    try {
      const savedPlayer = window.localStorage.getItem(`drawGuess:player:${code}`) ?? undefined;
      const data = await requestJson(`/api/rooms/${code}/join`, {
        method: "POST",
        body: JSON.stringify({ nickname, playerId: savedPlayer }),
      });

      if (!data.roomCode || !data.playerId) {
        throw new Error("Не удалось подключиться");
      }

      saveIdentity(data.roomCode, data.playerId);
      setState(data.state);
      setNotice("Подключено");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Комната не найдена");
    } finally {
      setLoading(false);
    }
  };

  const leaveRoom = () => {
    window.localStorage.removeItem("drawGuess:roomCode");
    setRoomCode(null);
    setPlayerId(null);
    setState(null);
    setNotice("");
    void fetchLeaderboard();
  };

  const sendGuess = async (body) => {
    if (!roomCode || !playerId) {
      return;
    }

    try {
      const data = await requestJson(`/api/rooms/${roomCode}/chat`, {
        method: "POST",
        body: JSON.stringify({ playerId, body }),
      });
      setState(data.state);
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Не удалось отправить ответ");
    }
  };

  const sendDrawing = async (drawing) => {
    if (!roomCode || !playerId || !state?.isArtist) {
      return;
    }

    try {
      await requestJson(`/api/rooms/${roomCode}/drawing`, {
        method: "POST",
        body: JSON.stringify({ playerId, drawing }),
      });
    } catch {
      // Drawing sync is best-effort to keep the canvas responsive.
    }
  };

  const nextRound = async () => {
    if (!roomCode || !playerId) {
      return;
    }

    setLoading(true);
    try {
      const data = await requestJson(`/api/rooms/${roomCode}/next`, {
        method: "POST",
        body: JSON.stringify({ playerId }),
      });
      setState(data.state);
      setNotice("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Раунд еще не завершен");
    } finally {
      setLoading(false);
    }
  };

  const copyRoomCode = async () => {
    if (!roomCode) {
      return;
    }

    await navigator.clipboard.writeText(roomCode).catch(() => undefined);
    setNotice("Код скопирован");
  };

  const activeRoomCode = state?.room.code ?? roomCode;

  return (
    <main className="app">
      <div className="app-blobs" aria-hidden="true">
        <div className="app-blob app-blob--fuchsia" />
        <div className="app-blob app-blob--cyan" />
        <div className="app-blob app-blob--amber" />
      </div>

      {showConfetti ? <Confetti /> : null}

      <section className="app-shell">
        <TopBar activeRoomCode={activeRoomCode} onLeave={leaveRoom} />

        {!state ? (
          <HomeScreen
            nickname={nickname}
            setNickname={setNickname}
            joinCode={joinCode}
            setJoinCode={setJoinCode}
            totalRounds={totalRounds}
            setTotalRounds={setTotalRounds}
            roundTime={roundTime}
            setRoundTime={setRoundTime}
            loading={loading}
            notice={notice}
            leaderboard={leaderboard}
            onCreate={createGameRoom}
            onJoin={joinGameRoom}
          />
        ) : (
          <GameShell
            state={state}
            notice={notice}
            loading={loading}
            onCopy={copyRoomCode}
            onSendGuess={sendGuess}
            onDrawingChange={sendDrawing}
            onNextRound={nextRound}
            onLeave={leaveRoom}
          />
        )}
      </section>
    </main>
  );
}

function TopBar({ activeRoomCode, onLeave }) {
  return (
    <header className="topbar">
      <div className="topbar-brand">
        <div className="topbar-logo">🎨</div>
        <div>
          <p className="eyebrow">online party game</p>
          <h1 className="topbar-title">Draw &amp; Guess</h1>
        </div>
      </div>
      {activeRoomCode ? (
        <div className="topbar-room">
          <span className="pill pill--dark">{activeRoomCode}</span>
          <button className="btn btn--ghost" onClick={onLeave}>
            В меню
          </button>
        </div>
      ) : null}
    </header>
  );
}

function HomeScreen(props) {
  return (
    <div className="home-grid">
      <section className="hero-card">
        <div className="hero-badge">⚡ Без регистрации · 2 игрока · realtime polling</div>
        <h2 className="hero-title">Рисуй. Угадывай. Побеждай друзей.</h2>
        <p className="hero-subtitle">
          Создайте комнату, отправьте код другу и играйте несколько раундов. Художник видит секретное слово,
          второй игрок угадывает его в чате.
        </p>

        <div className="setup-panel">
          <label className="field">
            <span className="field-label">Введите имя</span>
            <input
              className="input input--light"
              maxLength={24}
              placeholder="Jamshid"
              value={props.nickname}
              onChange={(event) => props.setNickname(event.target.value)}
            />
          </label>

          <div className="setup-grid">
            <SettingPills label="Раунды" options={ROUND_OPTIONS} value={props.totalRounds} onChange={props.setTotalRounds} />
            <SettingPills label="Время" suffix=" сек" options={TIME_OPTIONS} value={props.roundTime} onChange={props.setRoundTime} />
          </div>

          <div className="setup-actions">
            <button className="btn btn--primary" disabled={props.loading} onClick={props.onCreate}>
              Создать комнату
            </button>
            <div className="join-group">
              <input
                className="input input--code"
                placeholder="X8KD52"
                value={props.joinCode}
                onChange={(event) => props.setJoinCode(event.target.value.toUpperCase())}
              />
              <button className="btn btn--light" disabled={props.loading} onClick={props.onJoin}>
                Присоединиться
              </button>
            </div>
          </div>

          {props.notice ? <p className="notice notice--dark">{props.notice}</p> : null}
        </div>
      </section>

      <aside className="home-aside">
        <LeaderboardCard leaderboard={props.leaderboard} />
        <FeatureCard />
      </aside>
    </div>
  );
}

function SettingPills({ label, options, value, onChange, suffix = "" }) {
  return (
    <div className="setting-pills">
      <p className="setting-pills-label">{label}</p>
      <div className="setting-pills-grid">
        {options.map((option) => (
          <button
            className={`pill-btn ${value === option ? "pill-btn--active" : ""}`}
            key={option}
            onClick={() => onChange(option)}
          >
            {option}
            {suffix}
          </button>
        ))}
      </div>
    </div>
  );
}

function GameShell(props) {
  const { state } = props;

  if (state.room.status === "waiting") {
    return <LobbyScreen state={state} notice={props.notice} onCopy={props.onCopy} />;
  }

  if (state.room.status === "countdown") {
    return <CountdownScreen state={state} onCopy={props.onCopy} />;
  }

  if (state.room.status === "finished") {
    return <ResultScreen state={state} onLeave={props.onLeave} />;
  }

  return (
    <div className="game-grid">
      <section className="game-main">
        <GameHeader state={state} onCopy={props.onCopy} />
        <DrawingBoard state={state} onDrawingChange={props.onDrawingChange} />
        {state.room.status === "round_end" ? (
          <RoundEndCard state={state} loading={props.loading} onNextRound={props.onNextRound} />
        ) : null}
      </section>

      <aside className="game-aside">
        <ScoreBoard state={state} />
        <ChatPanel messages={state.messages} disabled={!state.me} onSend={props.onSendGuess} />
        {props.notice ? <p className="notice notice--amber">{props.notice}</p> : null}
      </aside>
    </div>
  );
}

function LobbyScreen({ state, notice, onCopy }) {
  return (
    <section className="panel-card panel-card--center lobby-card">
      <div className="lobby-icon">🔐</div>
      <p className="eyebrow eyebrow--cyan">Комната</p>
      <h2 className="lobby-code">{state.room.code}</h2>
      <button className="btn btn--dark btn--pill" onClick={onCopy}>
        Скопировать код
      </button>
      <div className="lobby-wait">
        <p className="lobby-wait-title">Ожидание второго игрока...</p>
        <p className="lobby-wait-text">Поделитесь кодом с другом. Игра начнется автоматически после подключения.</p>
        <div className="lobby-players">
          {state.players.map((player) => (
            <div className="lobby-player" key={player.id}>
              <p className="lobby-player-name">{player.nickname}</p>
              <p className="lobby-player-role">{player.seat === 0 ? "Создатель" : "Игрок"}</p>
            </div>
          ))}
        </div>
      </div>
      {notice ? <p className="notice notice--cyan">{notice}</p> : null}
    </section>
  );
}

function CountdownScreen({ state, onCopy }) {
  const value = Math.max(1, state.room.countdown);

  return (
    <section className="panel-card panel-card--center countdown-card">
      <p className="eyebrow eyebrow--cyan">Раунд {state.room.round}</p>
      <h2 className="countdown-title">Начало через</h2>
      <div className="countdown-number">{value}</div>
      <p className="countdown-hint">
        {state.isArtist ? `Вы художник. Слово: ${state.room.word}` : `Угадайте слово: ${state.room.maskedWord}`}
      </p>
      <button className="btn btn--light btn--pill" onClick={onCopy}>
        Код комнаты {state.room.code}
      </button>
    </section>
  );
}

function GameHeader({ state, onCopy }) {
  return (
    <div className="game-header">
      <div>
        <p className="eyebrow eyebrow--cyan">
          Раунд {state.room.round} / {state.room.totalRounds}
        </p>
        <h2 className="game-header-title">
          {state.isArtist ? `Слово: ${state.room.word}` : `Угадайте слово: ${state.room.maskedWord}`}
        </h2>
      </div>
      <div className="game-header-actions">
        <TimerBadge seconds={state.room.timeLeft} />
        {state.room.drawingActive && !state.isArtist ? (
          <span className="drawing-dot pill pill--emerald">Художник рисует</span>
        ) : null}
        <button className="btn btn--dark btn--pill" onClick={onCopy}>
          Код {state.room.code}
        </button>
      </div>
    </div>
  );
}

function TimerBadge({ seconds }) {
  const urgent = seconds <= 10;
  return <div className={`timer-badge ${urgent ? "timer-badge--urgent" : ""}`}>⏱ {seconds} сек</div>;
}

function DrawingBoard({ state, onDrawingChange }) {
  return (
    <section className="panel-card drawing-board">
      <DrawingCanvas
        canDraw={state.isArtist && state.room.status === "playing"}
        drawingData={state.room.drawingData}
        onDrawingChange={onDrawingChange}
      />
    </section>
  );
}

function DrawingCanvas({ canDraw, drawingData, onDrawingChange }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(EMPTY_DRAWING);
  const isDrawingRef = useRef(false);
  const activeStrokeRef = useRef(null);
  const [drawing, setDrawing] = useState(EMPTY_DRAWING);
  const [tool, setTool] = useState("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(7);

  useEffect(() => {
    drawingRef.current = drawing;
    redraw(canvasRef.current, drawing);
  }, [drawing]);

  useEffect(() => {
    const parsed = parseDrawing(drawingData);
    setDrawing(parsed);
  }, [drawingData]);

  const commitDrawing = useCallback(
    (nextDrawing) => {
      drawingRef.current = nextDrawing;
      setDrawing(nextDrawing);
      onDrawingChange(nextDrawing);
    },
    [onDrawingChange],
  );

  const getPoint = (event) => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return { x: 0, y: 0 };
    }

    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    };
  };

  const startDrawing = (event) => {
    if (!canDraw) {
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    isDrawingRef.current = true;
    activeStrokeRef.current = { points: [getPoint(event)], color, size, tool };
  };

  const moveDrawing = (event) => {
    if (!canDraw || !isDrawingRef.current || !activeStrokeRef.current) {
      return;
    }

    activeStrokeRef.current.points.push(getPoint(event));
    const preview = { ...drawingRef.current, strokes: [...drawingRef.current.strokes, activeStrokeRef.current] };
    redraw(canvasRef.current, preview);
  };

  const endDrawing = () => {
    if (!canDraw || !isDrawingRef.current || !activeStrokeRef.current) {
      return;
    }

    const stroke = activeStrokeRef.current;
    isDrawingRef.current = false;
    activeStrokeRef.current = null;

    if (stroke.points.length < 1) {
      return;
    }

    commitDrawing({ strokes: [...drawingRef.current.strokes, stroke].slice(-250), version: Date.now() });
  };

  const undo = () => {
    if (!canDraw) {
      return;
    }

    commitDrawing({ strokes: drawingRef.current.strokes.slice(0, -1), version: Date.now() });
  };

  const clear = () => {
    if (!canDraw) {
      return;
    }

    commitDrawing({ strokes: [], version: Date.now() });
  };

  return (
    <div className="canvas-wrap">
      <canvas
        ref={canvasRef}
        width={1000}
        height={620}
        className={`drawing-canvas ${canDraw ? "drawing-canvas--active" : "drawing-canvas--disabled"}`}
        onPointerDown={startDrawing}
        onPointerMove={moveDrawing}
        onPointerUp={endDrawing}
        onPointerCancel={endDrawing}
        onPointerLeave={endDrawing}
      />

      <div className="toolbar">
        <div className="toolbar-tools">
          <button className={`btn btn--toolbar ${tool === "pen" ? "btn--toolbar-active" : ""}`} onClick={() => setTool("pen")}>
            Карандаш
          </button>
          <button
            className={`btn btn--toolbar ${tool === "eraser" ? "btn--toolbar-active" : ""}`}
            onClick={() => setTool("eraser")}
          >
            Ластик
          </button>
        </div>
        <div className="toolbar-colors">
          {COLORS.map((item) => (
            <button
              aria-label={`Цвет ${item}`}
              className={`color-swatch ${color === item ? "color-swatch--active" : ""}`}
              key={item}
              onClick={() => setColor(item)}
              style={{ backgroundColor: item }}
            />
          ))}
        </div>
        <label className="toolbar-size">
          Толщина
          <input min={2} max={32} type="range" value={size} onChange={(event) => setSize(Number(event.target.value))} />
          <span>{size}</span>
        </label>
        <div className="toolbar-actions">
          <button className="btn btn--toolbar" disabled={!canDraw} onClick={undo}>
            Отмена
          </button>
          <button className="btn btn--toolbar-danger" disabled={!canDraw} onClick={clear}>
            Очистить
          </button>
        </div>
      </div>
    </div>
  );
}

function ScoreBoard({ state }) {
  return (
    <section className="panel-card scoreboard">
      <h3 className="panel-title">Очки</h3>
      <div className="scoreboard-list">
        {state.players.map((player) => {
          const isArtistNow = state.room.status !== "waiting" && state.room.word !== null && state.isArtist && state.me?.id === player.id;
          return (
            <div className="scoreboard-row" key={player.id}>
              <div>
                <p className="scoreboard-name">
                  {player.nickname} {state.me?.id === player.id ? "(вы)" : ""}
                </p>
                <p className="scoreboard-meta">
                  {player.online ? "online" : "offline"}
                  {isArtistNow ? " · художник" : ""}
                </p>
              </div>
              <span className="scoreboard-score">{player.score}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ChatPanel({ messages, disabled, onSend }) {
  const [value, setValue] = useState("");
  const listRef = useRef(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

  const submit = () => {
    const body = value.trim();
    if (!body) {
      return;
    }

    onSend(body);
    setValue("");
  };

  return (
    <section className="panel-card chat-panel">
      <h3 className="panel-title">Чат</h3>
      <div ref={listRef} className="chat-list">
        {messages.length === 0 ? <p className="chat-empty">Сообщений пока нет</p> : null}
        <div className="chat-messages">
          {messages.map((message) => (
            <div className={`chat-message ${message.type === "system" ? "chat-message--system" : ""}`} key={message.id}>
              <p className="chat-message-author">{message.author}</p>
              <p className="chat-message-body">{message.body}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="chat-input-row">
        <input
          className="input"
          disabled={disabled}
          placeholder="Введите ответ"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              submit();
            }
          }}
        />
        <button className="btn btn--dark" disabled={disabled} onClick={submit}>
          Отправить
        </button>
      </div>
    </section>
  );
}

function RoundEndCard({ state, loading, onNextRound }) {
  const isLastRound = state.room.round >= state.room.totalRounds;

  return (
    <section className="panel-card round-end-card">
      <p className="eyebrow eyebrow--cyan">Раунд завершен</p>
      <h3 className="round-end-title">Слово было: {state.room.word}</h3>
      <p className="round-end-text">
        {isLastRound ? "Все раунды сыграны — можно открыть результат." : "Игроки меняются ролями в следующем раунде."}
      </p>
      <button className="btn btn--light" disabled={loading} onClick={onNextRound}>
        {isLastRound ? "Показать победителя" : "Следующий раунд"}
      </button>
    </section>
  );
}

function ResultScreen({ state, onLeave }) {
  const winner = state.winner;

  return (
    <section className="panel-card panel-card--center result-card">
      <div className="result-trophy">🏆</div>
      <p className="eyebrow eyebrow--amber">Победитель</p>
      <h2 className="result-name">{winner?.nickname ?? "Ничья"}</h2>
      <p className="result-score">{winner?.score ?? 0} очков</p>
      <div className="result-players">
        {state.players.map((player) => (
          <div className="result-player" key={player.id}>
            <p className="result-player-name">{player.nickname}</p>
            <p className="result-player-score">{player.score}</p>
          </div>
        ))}
      </div>
      <button className="btn btn--dark" onClick={onLeave}>
        Вернуться в меню
      </button>
    </section>
  );
}

function LeaderboardCard({ leaderboard }) {
  return (
    <section className="panel-card leaderboard-card">
      <h3 className="panel-title">🏆 Таблица лидеров</h3>
      <div className="leaderboard-list">
        {leaderboard.length === 0 ? (
          <p className="leaderboard-empty">Пока нет завершенных игр. Станьте первым победителем!</p>
        ) : null}
        {leaderboard.map((entry, index) => (
          <div className="leaderboard-row" key={entry.nickname}>
            <span className="leaderboard-rank">{index + 1}</span>
            <div>
              <p className="leaderboard-name">{entry.nickname}</p>
              <p className="leaderboard-meta">
                {entry.games} игр · {entry.winRate}% побед
              </p>
            </div>
            <div className="leaderboard-stats">
              <p className="leaderboard-wins">{entry.wins} W</p>
              <p className="leaderboard-points">{entry.points} pts</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function FeatureCard() {
  return (
    <section className="feature-card">
      <h3 className="feature-title">⚙ Возможности</h3>
      <div className="feature-list">
        <p>✔ Комнаты с кодом приглашения</p>
        <p>✔ Canvas: карандаш, ластик, очистка, отмена, цвет и толщина</p>
        <p>✔ Несколько раундов, таймер и смена ролей</p>
        <p>✔ Мгновенный чат и проверка правильного ответа</p>
        <p>✔ Лидерборд: победы, игры, процент побед</p>
      </div>
    </section>
  );
}

function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 70 }).map((_, index) => (
        <span
          className="confetti-piece"
          key={index}
          style={{
            left: `${(index * 37) % 100}%`,
            backgroundColor: COLORS[index % COLORS.length],
            animationDelay: `${(index % 12) * 0.12}s`,
            animationDuration: `${2.4 + (index % 8) * 0.18}s`,
          }}
        />
      ))}
    </div>
  );
}

function parseDrawing(raw) {
  if (!raw) {
    return EMPTY_DRAWING;
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.strokes)) {
      return EMPTY_DRAWING;
    }

    return parsed;
  } catch {
    return EMPTY_DRAWING;
  }
}

function redraw(canvas, drawing) {
  if (!canvas) {
    return;
  }

  const context = canvas.getContext("2d");
  if (!context) {
    return;
  }

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  for (const stroke of drawing.strokes) {
    if (stroke.points.length === 0) {
      continue;
    }

    context.save();
    context.globalCompositeOperation = stroke.tool === "eraser" ? "destination-out" : "source-over";
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = stroke.size;
    context.strokeStyle = stroke.color;
    context.beginPath();
    context.moveTo(stroke.points[0].x * canvas.width, stroke.points[0].y * canvas.height);

    for (const point of stroke.points.slice(1)) {
      context.lineTo(point.x * canvas.width, point.y * canvas.height);
    }

    if (stroke.points.length === 1) {
      context.lineTo(stroke.points[0].x * canvas.width + 0.1, stroke.points[0].y * canvas.height + 0.1);
    }

    context.stroke();
    context.restore();
  }
}
