import { useState, useCallback, useEffect, useRef } from "react";
import { Chat } from "./components/Chat";
import { AdminPanel } from "./components/AdminPanel";
import { useWebSocket } from "./hooks/useWebSocket";
import {
  getStatus,
  getMessages,
  joinChat,
  adminLogin,
  getMyStats,
  getPreferences,
  updatePreferences,
  getPersonalizationAccess,
} from "./api";
import type {
  ChatMessage,
  ModelConfig,
  WSMessage,
  DiffusingMessage,
  UserSession,
  DisplayMessage,
  MyStatsResponse,
  PersonalizationAccess,
  UserPreferences,
} from "./types";

function resolveLanguageOption(language: string | undefined, options: string[]): string | undefined {
  if (!language) return undefined;
  const wanted = language.trim().toLowerCase();
  return options.find((option) => option.toLowerCase() === wanted);
}

function sameLanguage(a: string | undefined, b: string | undefined): boolean {
  return (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
}

function alignPreferencesToAccess(
  prefs: UserPreferences,
  access: PersonalizationAccess | null,
): UserPreferences {
  if (!access || access.available_languages.length === 0) {
    return prefs;
  }

  return {
    ...prefs,
    speaking_language:
      resolveLanguageOption(prefs.speaking_language, access.available_languages) ?? prefs.speaking_language,
    perceiving_language:
      resolveLanguageOption(prefs.perceiving_language, access.available_languages) ?? prefs.perceiving_language,
    target_language:
      resolveLanguageOption(prefs.target_language, access.available_languages) ?? prefs.target_language,
  };
}

function preferencesEqual(a: UserPreferences | null, b: UserPreferences | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.translation_enabled === b.translation_enabled &&
    sameLanguage(a.speaking_language, b.speaking_language) &&
    sameLanguage(a.perceiving_language, b.perceiving_language) &&
    sameLanguage(a.target_language, b.target_language)
  );
}

function App() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [displayMessages, setDisplayMessages] = useState<DisplayMessage[]>([]);
  const [model, setModel] = useState<ModelConfig | null>(null);
  const [username, setUsername] = useState("");
  const [enteredChat, setEnteredChat] = useState(false);
  const [showOriginals, setShowOriginals] = useState(false);
  const [showAdmin, setShowAdmin] = useState(false);
  const [adminAuthed, setAdminAuthed] = useState(false);
  const [adminPassInput, setAdminPassInput] = useState("");
  const [adminPassError, setAdminPassError] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [joinError, setJoinError] = useState("");

  const [session, setSession] = useState<UserSession | null>(null);
  const [myStats, setMyStats] = useState<MyStatsResponse | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [preferencesDraft, setPreferencesDraft] = useState<UserPreferences | null>(null);
  const [personalizationAccess, setPersonalizationAccess] = useState<PersonalizationAccess | null>(null);
  const [preferencesSaving, setPreferencesSaving] = useState(false);
  const [preferencesError, setPreferencesError] = useState("");

  const [liveStats, setLiveStats] = useState({
    total_messages: 0,
    total_tokens: 0,
    active_users: 0,
  });

  const [diffusing, setDiffusing] = useState<Map<string, DiffusingMessage>>(new Map());
  const [pipeline, setPipeline] = useState<string | null>(null);
  const recentSystemEventsRef = useRef<Set<string>>(new Set());
  const historyRequestRef = useRef(0);
  const preferencesRef = useRef<UserPreferences | null>(null);
  const preferencesVersionRef = useRef(0);
  const preferencesDraftDirtyRef = useRef(false);

  useEffect(() => {
    preferencesRef.current = preferences;
  }, [preferences]);

  const setPreferencesDraftDirtyState = useCallback((dirty: boolean) => {
    preferencesDraftDirtyRef.current = dirty;
  }, []);

  const setPreferencesDraftState = useCallback((nextDraft: UserPreferences | null, dirty: boolean) => {
    setPreferencesDraft(nextDraft);
    setPreferencesDraftDirtyState(dirty);
  }, [setPreferencesDraftDirtyState]);

  const chatIdentity = useCallback((msg: Pick<ChatMessage, "msg_id" | "user" | "timestamp" | "message" | "original">) => {
    return msg.msg_id ?? `${msg.user}::${msg.timestamp}::${msg.original ?? msg.message}`;
  }, []);

  const mergeChatMessages = useCallback((incoming: ChatMessage[]) => {
    setMessages((prev) => {
      const merged = new Map<string, ChatMessage>();
      for (const item of prev) {
        merged.set(chatIdentity(item), item);
      }
      for (const item of incoming) {
        merged.set(chatIdentity(item), item);
      }
      return Array.from(merged.values()).sort((a, b) => a.timestamp - b.timestamp);
    });

    setDisplayMessages((prev) => {
      const systemItems = prev.filter((item) => item.kind === "system");
      const chats = new Map<string, DisplayMessage>();

      for (const item of prev) {
        if (item.kind === "chat") {
          chats.set(chatIdentity(item), item);
        }
      }

      for (const item of incoming) {
        chats.set(chatIdentity(item), { ...item, kind: "chat" });
      }

      return [
        ...systemItems,
        ...Array.from(chats.values()).sort((a, b) => a.timestamp - b.timestamp),
      ].sort((a, b) => a.timestamp - b.timestamp);
    });
  }, [chatIdentity]);

  const replaceChatMessages = useCallback((incoming: ChatMessage[]) => {
    const deduped = Array.from(
      incoming.reduce((acc, item) => acc.set(chatIdentity(item), item), new Map<string, ChatMessage>()).values(),
    ).sort((a, b) => a.timestamp - b.timestamp);

    setMessages(deduped);
    setDisplayMessages((prev) => {
      const systemItems = prev.filter((item) => item.kind === "system");
      return [
        ...systemItems,
        ...deduped.map((item) => ({ ...item, kind: "chat" as const })),
      ].sort((a, b) => a.timestamp - b.timestamp);
    });
  }, [chatIdentity]);

  const addSystemMessage = useCallback((text: string, eventKey?: string, timestamp?: number) => {
    if (eventKey) {
      if (recentSystemEventsRef.current.has(eventKey)) return;
      recentSystemEventsRef.current.add(eventKey);
      if (recentSystemEventsRef.current.size > 50) {
        const first = recentSystemEventsRef.current.values().next().value;
        if (first) recentSystemEventsRef.current.delete(first);
      }
    }

    const sysMsg: DisplayMessage = {
      kind: "system",
      type: "system",
      text,
      timestamp: timestamp ?? Date.now() / 1000,
    };
    setDisplayMessages((prev) => [...prev, sysMsg].sort((a, b) => a.timestamp - b.timestamp));
  }, []);

  const applyHistory = useCallback((msgs: Array<{ msg_id?: string; user: string; original: string; rewritten: string; timestamp: number; token_estimate?: number; translation_language?: string | null; source_language?: string | null }>) => {
    const chatMsgs: ChatMessage[] = msgs.map((m) => ({
      msg_id: m.msg_id,
      user: m.user,
      message: m.rewritten,
      original: m.original,
      timestamp: m.timestamp,
      tone_name: "",
      token_estimate: m.token_estimate,
      tone_applied: false,
      translation_language: m.translation_language,
      source_language: m.source_language,
    }));
    replaceChatMessages(chatMsgs);
  }, [replaceChatMessages]);

  const refreshHistory = useCallback((prefsOverride?: UserPreferences | null) => {
    const requestId = ++historyRequestRef.current;
    const effectivePreferences = prefsOverride ?? preferencesRef.current;
    const limit = effectivePreferences?.translation_enabled ? 10 : 100;

    return getMessages(limit)
      .then((msgs) => {
        if (requestId === historyRequestRef.current) {
          applyHistory(msgs);
        }
      })
      .catch((err) => {
        if (requestId === historyRequestRef.current) {
          console.error("History refresh failed:", err);
        }
      });
  }, [applyHistory]);

  const applyPreferencesSnapshot = useCallback((
    nextPreferences: UserPreferences,
    nextAccess?: PersonalizationAccess,
    options?: { syncDraft?: boolean },
  ) => {
    const access = nextAccess ?? personalizationAccess;
    const alignedPreferences = alignPreferencesToAccess(nextPreferences, access);
    setPreferences(alignedPreferences);
    if (options?.syncDraft || !preferencesDraftDirtyRef.current) {
      setPreferencesDraftState(alignedPreferences, false);
    }
    if (nextAccess) {
      setPersonalizationAccess(nextAccess);
    }
  }, [personalizationAccess, setPreferencesDraftState]);

  const handleWS = useCallback((msg: WSMessage) => {
    switch (msg.type) {
      case "diffusion_start": {
        const dm: DiffusingMessage = {
          msg_id: msg.msg_id,
          user: msg.user,
          original: msg.original,
          currentContent: msg.original,
          step: 0,
          timestamp: msg.timestamp,
          tone_name: "",
        };
        setDiffusing((prev) => {
          const next = new Map(prev);
          next.set(msg.msg_id, dm);
          return next;
        });
        setPipeline("diffusing");
        break;
      }

      case "diffusion_step": {
        setDiffusing((prev) => {
          const existing = prev.get(msg.msg_id);
          if (!existing) return prev;
          const next = new Map(prev);
          next.set(msg.msg_id, {
            ...existing,
            currentContent: msg.content,
            step: msg.step,
          });
          return next;
        });
        break;
      }

      case "chat": {
        const chatMsg: ChatMessage = {
          user: msg.user,
          message: msg.message,
          original: msg.original,
          timestamp: msg.timestamp,
          tone_name: "",
          msg_id: msg.msg_id,
          diffused: msg.diffused,
          rewrite_status: msg.rewrite_status,
          token_estimate: msg.token_estimate,
          tone_applied: false,
          translation_language: msg.translation_language,
          source_language: msg.source_language,
        };
        mergeChatMessages([chatMsg]);

        if (msg.msg_id) {
          setDiffusing((prev) => {
            if (!prev.has(msg.msg_id!)) return prev;
            const next = new Map(prev);
            next.delete(msg.msg_id!);
            return next;
          });
        }
        setPipeline(null);
        break;
      }

      case "context_reset":
        setMessages([]);
        setDisplayMessages([]);
        recentSystemEventsRef.current.clear();
        addSystemMessage("Chat history cleared by admin", `reset:${msg.timestamp ?? "now"}`, msg.timestamp);
        break;

      case "user_joined":
        addSystemMessage(`${msg.username} joined the chat`, `joined:${msg.username}:${msg.timestamp ?? msg.user_count}`, msg.timestamp);
        setLiveStats((prev) => ({ ...prev, active_users: msg.user_count }));
        break;

      case "user_left":
        addSystemMessage(`${msg.username} left the chat`, `left:${msg.username}:${msg.timestamp ?? msg.user_count}`, msg.timestamp);
        setLiveStats((prev) => ({ ...prev, active_users: msg.user_count }));
        break;

      case "stats_update":
        setLiveStats({
          total_messages: msg.total_messages,
          total_tokens: msg.total_tokens,
          active_users: msg.active_users,
        });
        break;

      case "pong":
        break;
    }
  }, [addSystemMessage, mergeChatMessages]);

  const websocketKey = session?.user_id ?? "guest";

  const { connected } = useWebSocket(handleWS, websocketKey);

  useEffect(() => {
    if (!enteredChat) return;
    void refreshHistory();
  }, [enteredChat, refreshHistory]);

  useEffect(() => {
    getStatus()
      .then((s) => {
        setModel(s.model);
        setLiveStats((prev) => ({
          ...prev,
          total_messages: s.message_count,
          active_users: s.connected_clients,
        }));
      })
      .catch(console.error);

  }, []);

  useEffect(() => {
    if (!enteredChat) return;
    const fetchStats = () => {
      getMyStats().then(setMyStats).catch(() => {});
      const requestVersion = preferencesVersionRef.current;
      getPreferences()
        .then((res) => {
          if (requestVersion !== preferencesVersionRef.current) return;
          applyPreferencesSnapshot(res.preferences, res.access);
        })
        .catch(() => {});
    };
    fetchStats();
    const interval = setInterval(fetchStats, 15000);
    return () => clearInterval(interval);
  }, [applyPreferencesSnapshot, enteredChat]);

  const handleJoin = useCallback(async () => {
    const trimmed = username.trim();
    if (!trimmed) return;
    setJoinError("");
    try {
      const userSession = await joinChat(trimmed);
      setSession(userSession);
      applyPreferencesSnapshot(userSession.preferences, undefined, { syncDraft: true });
      setAdminAuthed(userSession.role === "admin");
      setEnteredChat(true);
      const requestVersion = preferencesVersionRef.current;
      getPreferences()
        .then((res) => {
          if (requestVersion !== preferencesVersionRef.current) return;
          applyPreferencesSnapshot(res.preferences, res.access, { syncDraft: true });
        })
        .catch(() => {});
    } catch (err) {
      if (err instanceof Error && err.message.includes("404")) {
        setEnteredChat(true);
      } else {
        setJoinError(err instanceof Error ? err.message : "Failed to join");
      }
    }
  }, [applyPreferencesSnapshot, username]);

  const handleAdminLogin = useCallback(async () => {
    setAdminPassError(false);
    try {
      const updatedSession = await adminLogin(adminPassInput);
      setSession(updatedSession);
      applyPreferencesSnapshot(updatedSession.preferences, undefined, { syncDraft: true });
      setAdminAuthed(true);
      setShowAdmin(true);
      setAdminPassInput("");
      getPersonalizationAccess().then(setPersonalizationAccess).catch(() => {});
    } catch (err) {
      setAdminPassError(true);
    }
  }, [adminPassInput, applyPreferencesSnapshot]);

  const toggleAdmin = () => {
    if (adminAuthed) {
      setShowAdmin(!showAdmin);
    } else {
      setShowAdmin(!showAdmin);
    }
  };

  const savePreferences = useCallback(async () => {
    if (!preferencesDraft || !preferences) return;

    const mutationVersion = ++preferencesVersionRef.current;
    const nextPreferences = preferencesDraft;
    const updates: {
      translation_enabled: boolean;
      perceiving_language: string;
      target_language: string;
    } = {
      translation_enabled: nextPreferences.translation_enabled,
      perceiving_language: nextPreferences.perceiving_language,
      target_language: nextPreferences.perceiving_language,
    };

    if (!hasPreferenceChanges) {
      setPreferencesError("");
      return;
    }

    setPreferencesSaving(true);
    setPreferencesError("");

    try {
      const res = await updatePreferences(updates);
      if (mutationVersion === preferencesVersionRef.current) {
        const savedPreferences = alignPreferencesToAccess(res.preferences, res.access);
        applyPreferencesSnapshot(savedPreferences, res.access, { syncDraft: true });
        setPreferencesError("");
      }
    } catch (err) {
      if (mutationVersion === preferencesVersionRef.current) {
        setPreferencesDraftDirtyState(true);
      }
      setPreferencesError(err instanceof Error ? err.message : "Failed to save preferences");
    } finally {
      setPreferencesSaving(false);
    }
  }, [applyPreferencesSnapshot, personalizationAccess, preferences, preferencesDraft, setPreferencesDraftDirtyState]);

  const resetPreferencesDraft = useCallback(() => {
    if (preferences) {
      setPreferencesDraftState(alignPreferencesToAccess(preferences, personalizationAccess), false);
    }
    setPreferencesError("");
  }, [personalizationAccess, preferences, setPreferencesDraftState]);

  const hasPreferenceChanges = !preferencesEqual(
    preferences ? alignPreferencesToAccess(preferences, personalizationAccess) : null,
    preferencesDraft,
  );

  if (!enteredChat) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-full max-w-sm px-6">
          <h1 className="text-3xl font-bold text-white mb-2 text-center">Tchaikovskussy</h1>
          <p className="text-sm text-gray-500 mb-8 text-center">
            Communication-first chat with built-in language bridging
          </p>
          <div className="space-y-4">
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && username.trim()) handleJoin();
              }}
              placeholder="Enter your name"
              autoFocus
              className="w-full bg-gray-800 text-white rounded-lg px-4 py-3 text-sm placeholder-gray-500 border border-gray-700 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
            />
            <button
              onClick={handleJoin}
              disabled={!username.trim()}
              className="w-full px-4 py-3 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Join Chat
            </button>
            {joinError && <p className="text-xs text-red-400 text-center">{joinError}</p>}
          </div>
          <div className="mt-6 flex items-center justify-center gap-2 text-xs text-gray-600">
            <span className={`w-2 h-2 rounded-full ${connected ? "bg-green-500" : "bg-red-500"}`} />
            {connected ? "Connected" : "Connecting..."}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col">
      <header className="flex items-center justify-between px-4 py-2 border-b border-gray-800 bg-gray-900">
        <div className="flex items-center gap-3">
          <h1 className="text-sm font-bold text-white">Tchaikovskussy</h1>
          <span className={`w-2 h-2 rounded-full ${connected ? "bg-green-500" : "bg-red-500"}`} />
          <div className="hidden sm:flex items-center gap-2 text-xs text-gray-500">
            <span className="font-mono">{liveStats.total_messages}</span>
            <span className="text-gray-700">msgs</span>
            <span className="text-gray-700">·</span>
            <span className="font-mono">{liveStats.total_tokens.toLocaleString()}</span>
            <span className="text-gray-700">tokens</span>
            <span className="text-gray-700">·</span>
            <span className="font-mono">{liveStats.active_users}</span>
            <span className="text-gray-700">online</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-gray-500">{username}</span>
            {session?.role === "admin" && (
              <span className="px-1.5 py-0.5 text-[10px] rounded bg-purple-600/30 text-purple-300 border border-purple-500/30">
                admin
              </span>
            )}
            {myStats && (
              <span className="text-[10px] text-gray-600 font-mono">
                ({myStats.total_messages} msgs / {myStats.total_tokens_used.toLocaleString()} tok)
              </span>
            )}
          </div>

          <button
            onClick={() => {
              setShowHelp(!showHelp);
              if (!showHelp) {
                setShowSettings(false);
                setShowAdmin(false);
              }
            }}
            className={`px-3 py-1 text-xs rounded-md border transition-colors ${
              showHelp
                ? "bg-emerald-600/20 border-emerald-500 text-emerald-300"
                : "bg-gray-800 border-gray-700 text-gray-400 hover:border-gray-600"
            }`}
          >
            Help
          </button>

          <button
            onClick={() => {
              setShowSettings(!showSettings);
              if (!showSettings) {
                setShowHelp(false);
                resetPreferencesDraft();
              }
            }}
            className={`px-3 py-1 text-xs rounded-md border transition-colors ${
              showSettings && !showAdmin && !showHelp
                ? "bg-gray-700/50 border-gray-600 text-gray-300"
                : "bg-gray-800 border-gray-700 text-gray-400 hover:border-gray-600"
            }`}
          >
            Settings
          </button>

          <button
            onClick={() => {
              setShowHelp(false);
              toggleAdmin();
            }}
            className={`px-3 py-1 text-xs rounded-md border transition-colors ${
              showAdmin && adminAuthed && !showHelp
                ? "bg-indigo-600/20 border-indigo-500 text-indigo-300"
                : "bg-gray-800 border-gray-700 text-gray-400 hover:border-gray-600"
            }`}
          >
            Admin
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        <div className={`flex-1 flex flex-col ${(showAdmin || showSettings || showHelp) ? "border-r border-gray-800" : ""}`}>
          <Chat
            messages={messages}
            displayMessages={displayMessages}
            diffusing={diffusing}
            username={username}
            showOriginals={showOriginals}
            pipeline={pipeline}
            onPipelineChange={setPipeline}
            liveStats={liveStats}
          />
        </div>

        {showAdmin && !adminAuthed && (
          <div className="w-80 flex-shrink-0 bg-gray-900/30 flex items-center justify-center">
            <div className="px-6 w-full">
              <h3 className="text-sm font-semibold text-gray-300 mb-4 text-center uppercase tracking-wide">Admin Access</h3>
              <input
                type="password"
                value={adminPassInput}
                onChange={(e) => {
                  setAdminPassInput(e.target.value);
                  setAdminPassError(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleAdminLogin();
                }}
                placeholder="Password"
                autoFocus
                className={`w-full bg-gray-800 text-white text-sm rounded-md px-3 py-2 border ${adminPassError ? "border-red-500" : "border-gray-700"} focus:outline-none focus:border-indigo-500 transition-colors`}
              />
              {adminPassError && <p className="text-xs text-red-400 mt-1">Wrong password</p>}
              <button
                onClick={handleAdminLogin}
                className="w-full mt-3 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-500 transition-colors"
              >
                Unlock
              </button>
              <button
                onClick={() => setShowAdmin(false)}
                className="w-full mt-2 px-4 py-2 text-gray-500 text-xs hover:text-gray-300 transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {showAdmin && adminAuthed && (
          <div className="w-80 flex-shrink-0 bg-gray-900/30">
            <AdminPanel
              model={model}
              onModelUpdate={setModel}
              showOriginals={showOriginals}
              onToggleOriginals={() => setShowOriginals(!showOriginals)}
              personalizationAccess={personalizationAccess}
              onPersonalizationAccessUpdate={setPersonalizationAccess}
            />
          </div>
        )}

        {showHelp && (
          <div className="w-80 flex-shrink-0 bg-gray-900/30">
            <div className="px-4 py-3 border-b border-gray-800 bg-gray-900/50">
              <h2 className="text-lg font-semibold text-white">Help</h2>
            </div>
            <div className="px-4 py-4 space-y-5 text-sm text-gray-300">
              <section>
                <h3 className="text-sm font-semibold text-emerald-300 mb-2 uppercase tracking-wide">Quick Start</h3>
                <div className="space-y-2 text-gray-400">
                  <p>1. Pick the language you want to read under <span className="text-gray-200">I hear</span>.</p>
                  <p>2. Turn on BabelFish translation if you want the room translated for you.</p>
                  <p>3. Type normally. The app detects what language you wrote in.</p>
                  <p>4. Other users can read you in their own language.</p>
                </div>
              </section>

              <section>
                <h3 className="text-sm font-semibold text-emerald-300 mb-2 uppercase tracking-wide">What The Labels Mean</h3>
                <div className="space-y-2 text-gray-400">
                  <p><span className="text-gray-200">heard as X</span> means this is the version generated for your reading language.</p>
                  <p><span className="text-gray-200">spoken in X</span> is inferred from the sender&apos;s message.</p>
                  <p><span className="text-gray-200">Show original messages</span> lets you compare the translated version with the sender&apos;s source text.</p>
                </div>
              </section>

              <section>
                <h3 className="text-sm font-semibold text-emerald-300 mb-2 uppercase tracking-wide">Tips</h3>
                <div className="space-y-2 text-gray-400">
                  <p>Turn BabelFish off if you want to read messages in their original form.</p>
                  <p>If a language you need is missing, ask an admin to add it in BabelFish Access.</p>
                  <p>Admins can still choose the provider and model without enabling any tone modification.</p>
                </div>
              </section>
            </div>
          </div>
        )}

        {showSettings && !showAdmin && !showHelp && (
          <div className="w-72 flex-shrink-0 bg-gray-900/30">
            <div className="px-4 py-3 border-b border-gray-800 bg-gray-900/50">
              <h2 className="text-lg font-semibold text-white">Settings</h2>
            </div>
            <div className="px-4 py-4 space-y-4">
              <section>
                <h3 className="text-sm font-semibold text-gray-300 mb-3 uppercase tracking-wide">Personalization</h3>
                <div className="space-y-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showOriginals}
                      onChange={() => setShowOriginals(!showOriginals)}
                      className="accent-indigo-500"
                    />
                    <span className="text-sm text-gray-400">Show original messages</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                      checked={preferencesDraft?.translation_enabled ?? preferences?.translation_enabled ?? false}
                      onChange={(e) => {
                        if (!preferencesDraft) return;
                        setPreferencesDraftState({
                          ...preferencesDraft,
                          translation_enabled: e.target.checked,
                        }, true);
                      }}
                        disabled={preferencesSaving || !preferences}
                        className="accent-emerald-500"
                    />
                    <span className="text-sm text-gray-400">Enable BabelFish translation</span>
                  </label>

                  {preferencesDraft && personalizationAccess && (
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">I hear</label>
                      <select
                        value={
                          resolveLanguageOption(
                            preferencesDraft.perceiving_language,
                            personalizationAccess.available_languages,
                          ) ?? personalizationAccess.available_languages[0]
                        }
                        onChange={(e) => {
                          if (!preferencesDraft) return;
                          setPreferencesDraftState(
                            {
                              ...preferencesDraft,
                              perceiving_language: e.target.value,
                              target_language: e.target.value,
                            },
                            true,
                          );
                        }}
                        disabled={preferencesSaving || personalizationAccess.available_languages.length === 0}
                        className="w-full bg-gray-800 text-white text-sm rounded-md px-3 py-2 border border-gray-700 focus:outline-none focus:border-emerald-500 transition-colors"
                      >
                        {personalizationAccess.available_languages.map((language) => (
                          <option key={language} value={language}>{language}</option>
                        ))}
                      </select>
                      <p className="text-xs text-gray-600 mt-1">BabelFish translates every message into this language for you.</p>
                    </div>
                  )}

                  {preferencesError && <p className="text-xs text-red-400">{preferencesError}</p>}

                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => {
                        void savePreferences();
                      }}
                      disabled={preferencesSaving || !hasPreferenceChanges}
                      className="flex-1 px-3 py-2 bg-emerald-600 text-white text-sm font-medium rounded-md hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      {preferencesSaving ? "Saving..." : "Save Settings"}
                    </button>
                    <button
                      onClick={resetPreferencesDraft}
                      disabled={preferencesSaving || !hasPreferenceChanges}
                      className="px-3 py-2 bg-gray-800 text-gray-300 text-sm rounded-md border border-gray-700 hover:border-gray-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              </section>

              {myStats && (
                <section>
                  <h3 className="text-sm font-semibold text-gray-300 mb-2 uppercase tracking-wide">Your Stats</h3>
                  <div className="text-xs text-gray-500 space-y-1">
                    <div>Messages: <span className="font-mono text-gray-400">{myStats.total_messages}</span></div>
                    <div>Tokens used: <span className="font-mono text-gray-400">{myStats.total_tokens_used.toLocaleString()}</span></div>
                    <div>Role: <span className={myStats.role === "admin" ? "text-purple-400" : "text-gray-400"}>{myStats.role}</span></div>
                    <div>Heard language: <span className="text-gray-400">{myStats.preferences.translation_enabled ? myStats.preferences.perceiving_language : "original"}</span></div>
                    <div>Translation: <span className="text-gray-400">{myStats.preferences.translation_enabled ? "on" : "off"}</span></div>
                  </div>
                </section>
              )}

              {model && (
                <section>
                  <div className="text-xs text-gray-600 space-y-1">
                    <div>Model: {model.model}</div>
                    <div>Provider: {model.provider}</div>
                  </div>
                </section>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App
