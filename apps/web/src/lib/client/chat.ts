import { authClient } from "@/lib/client/auth";
import {
  applyUpdates,
  type Conversation,
  type ConversationUpdate,
  noConversation,
  reconnectPlan,
  rejoinPlan,
} from "@/lib/client/chat-conversation";
import { env } from "@/lib/env/client";
import {
  type ChatNotFound,
  ChatUnavailable,
  type StaffAccessRequired,
  Unauthorized,
} from "@apollo/chat/errors";
import { ChatAuth, ChatRpcs } from "@apollo/chat/protocol";
import {
  Clock,
  Duration,
  Effect,
  Latch,
  Layer,
  Schedule,
  Schema,
  Stream,
} from "effect";
import { Headers } from "effect/http";
import { Jwt } from "effect/jose";
import { Atom, AtomRpc } from "effect/reactivity";
import { RpcClient, RpcMiddleware, RpcSerialization } from "effect/rpc";
import { Socket } from "effect/socket";

const TokenLifetime = Schema.Struct({ iat: Schema.Int, exp: Schema.Int });

// a token request slower than this is given up on, so its Join backs off and the panel shows it
const TOKEN_TIMEOUT = "10 seconds";

/**
 * The viewer's chat token, shared by every call and reused until 80% of its lifetime has passed,
 * so a call never starts with one about to expire.
 * A Join refused with TokenExpired or SessionEnded drops it, so the rejoin fetches a fresh one or
 * learns the viewer is signed out.
 * A request that fails or times out is ChatUnavailable, which a Join rejoins after like any drop.
 */
let cachedToken: { token: string; refreshAt: number } | null = null;

const currentToken = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis;
  if (cachedToken !== null && now < cachedToken.refreshAt) {
    return cachedToken.token;
  }
  const { data, error } = yield* Effect.tryPromise({
    try: (signal) => authClient.token({ fetchOptions: { signal } }),
    catch: () => new ChatUnavailable(),
  }).pipe(
    Effect.timeoutOrElse({
      duration: TOKEN_TIMEOUT,
      orElse: () => Effect.fail(new ChatUnavailable()),
    }),
  );
  if (data === null) {
    return yield* error.status === 401
      ? new Unauthorized()
      : new ChatUnavailable();
  }
  const { iat, exp } = yield* Jwt.decodeUnverified(data.token).pipe(
    Effect.flatMap(({ claims }) =>
      Schema.decodeUnknownEffect(TokenLifetime)(claims),
    ),
    Effect.orDie,
  );
  cachedToken = { token: data.token, refreshAt: now + (exp - iat) * 800 };
  return data.token;
});

// attaches the current token to every call
const ChatAuthClient = RpcMiddleware.layerClient(
  ChatAuth,
  ({ request, next }) =>
    Effect.flatMap(currentToken, (token) =>
      next({
        ...request,
        headers: Headers.set(
          request.headers,
          "authorization",
          `Bearer ${token}`,
        ),
      }),
    ),
);

// open while the chat socket is, so a Join that ended with the socket knows when it's back
const socketOpen = Latch.makeUnsafe(false);

/**
 * The socket's reconnect delays, as reconnectPlan gives them.
 * The RPC client's default policy never starts over: once a tab's socket has failed a few times,
 * every later drop waits its longest delay.
 */
const reconnectPolicy = Schedule.fromStepWithMetadata(
  Effect.sync(() => {
    let failures = 0;
    return ({ elapsedSincePrevious }: Schedule.InputMetadata<unknown>) => {
      const plan = reconnectPlan(failures, elapsedSincePrevious);
      failures = plan.failures;
      return Effect.succeed<[number, Duration.Duration]>([
        plan.wait,
        Duration.millis(plan.wait),
      ]);
    };
  }),
);

/**
 * The chat RPC client over one websocket, opened while any chat atom is mounted and reopened
 * whenever it drops.
 * It only loads with the chat panel, which renders only when VITE_CHAT_URL is set.
 */
export class ChatClient extends AtomRpc.Service<ChatClient>()("ChatClient", {
  group: ChatRpcs,
  protocol: RpcClient.layerProtocolSocket({
    retryPolicy: reconnectPolicy,
  }).pipe(
    Layer.provide(
      Layer.succeed(RpcClient.ConnectionHooks, {
        onConnect: Effect.asVoid(socketOpen.open),
        onDisconnect: Effect.asVoid(socketOpen.close),
      }),
    ),
    Layer.provide(
      Socket.layerWebSocket(
        Effect.suspend(() =>
          env.VITE_CHAT_URL === undefined
            ? Effect.die("VITE_CHAT_URL is unset")
            : Effect.succeed(new URL("/rpc", env.VITE_CHAT_URL).href),
        ),
      ),
    ),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
    Layer.provide(RpcSerialization.layerJson),
    Layer.merge(ChatAuthClient),
  ),
}) {}

// why the viewer can't read the chat, which ends it for good
export type ChatEnded = Unauthorized | ChatNotFound | StaffAccessRequired;

// the tab shown again, having been hidden or frozen
const shown = Effect.callback<void>((resume) => {
  const controller = new AbortController();
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.visibilityState === "visible") resume(Effect.void);
    },
    { signal: controller.signal },
  );
  return Effect.sync(() => controller.abort());
});

/**
 * Waits before a rejoin, for `wait` ms at most.
 * A socket that was down when the Join ended cuts the wait short by coming back.
 * So does the tab being shown again, which the result is true for: a browser throttles a hidden
 * tab's timers and closes a frozen tab's socket, so whoever comes back to it is owed a new try.
 */
const rejoinPause = (wait: number) =>
  Effect.raceFirst(
    Effect.as(
      Latch.isOpen(socketOpen)
        ? Effect.sleep(wait)
        : Effect.raceFirst(Effect.sleep(wait), socketOpen.await),
      false,
    ),
    Effect.as(shown, true),
  );

/**
 * A trade's chat, ending for good only when the viewer can't read it; any other end rejoins after
 * the last item it saw, as rejoinPlan and rejoinPause say.
 * A refresh (Try again) keeps what has loaded and rejoins after it at once, unless the chat had
 * ended.
 * The tab being shown again does the same for a chat that is waiting to rejoin.
 */
export const conversationAtom = Atom.family((tradeId: string) => {
  // what has loaded, which a refresh (Try again) rejoins after
  let loaded: Conversation | null = null;
  return ChatClient.runtime.atom(() => {
    const start =
      loaded === null
        ? noConversation
        : applyUpdates(loaded, [{ _tag: "Down", failures: 0 }]);
    return Stream.unwrap(
      Effect.gen(function* () {
        const client = yield* ChatClient;
        let afterId = start.items.at(-1)?.id;
        let failures = 0;

        const join = (): Stream.Stream<ConversationUpdate, ChatEnded> =>
          Stream.suspend(() =>
            client(
              "Join",
              afterId === undefined ? { tradeId } : { tradeId, afterId },
            ),
          ).pipe(
            Stream.tap((item) =>
              Effect.sync(() => {
                failures = 0;
                if (item._tag !== "CaughtUp") {
                  afterId = item.id;
                }
              }),
            ),
            Stream.catch((error) => {
              if (
                error._tag === "Unauthorized" ||
                error._tag === "ChatNotFound" ||
                error._tag === "StaffAccessRequired"
              ) {
                return Stream.fail(error);
              }
              const { fresh, quiet, wait } = rejoinPlan(error, failures);
              if (fresh) cachedToken = null;
              failures += 1;
              const rejoin = Stream.unwrap(
                Effect.map(rejoinPause(wait), (back) => {
                  if (!back) return join();
                  failures = 0;
                  return Stream.make({ _tag: "Down", failures } as const).pipe(
                    Stream.concat(join()),
                  );
                }),
              );
              return quiet
                ? rejoin
                : Stream.make({ _tag: "Down", failures } as const).pipe(
                    Stream.concat(rejoin),
                  );
            }),
          );

        return join().pipe(
          // an ended chat starts fresh on the next refresh
          Stream.tapError(() =>
            Effect.sync(() => {
              loaded = null;
            }),
          ),
          Stream.chunks,
          Stream.scan(() => start, applyUpdates),
          Stream.tap((conversation) =>
            Effect.sync(() => {
              loaded = conversation;
            }),
          ),
        );
      }),
    );
  });
});

// a message report's own copy of the message, as staff read it
export const reportedMessageAtom = Atom.family((reportId: string) =>
  ChatClient.query("ReportedMessage", { reportId }),
);
