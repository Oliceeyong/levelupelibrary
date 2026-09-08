import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";
import { toast } from "sonner";
import { endGroupCall, pollCallSignals, sendCallSignal, type CallPayload } from "@/lib/community.functions";
import { Button } from "@/components/ui/button";

const ICE = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };

/**
 * Browser-to-browser group call (mesh). Signalling travels through the
 * database; media flows directly between participants.
 */
export function GroupCall({
  callId,
  kind,
  onLeave,
}: {
  callId: string;
  kind: "audio" | "video";
  onLeave: () => void;
}) {
  const signalFn = useServerFn(sendCallSignal);
  const pollFn = useServerFn(pollCallSignals);
  const endFn = useServerFn(endGroupCall);

  const peers = useRef(new Map<string, RTCPeerConnection>());
  const localStream = useRef<MediaStream | null>(null);
  const localVideo = useRef<HTMLVideoElement | null>(null);
  const since = useRef<string | undefined>(undefined);
  const [remotes, setRemotes] = useState<Array<{ id: string; stream: MediaStream }>>([]);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(kind === "video");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const send = (payload: CallPayload, toUser?: string) =>
      signalFn({ data: { callId, payload, ...(toUser ? { toUser } : {}) } }).catch(() => {});

    const makePeer = (peerId: string) => {
      const existing = peers.current.get(peerId);
      if (existing) return existing;
      const pc = new RTCPeerConnection(ICE);
      localStream.current?.getTracks().forEach((t) => pc.addTrack(t, localStream.current!));
      pc.onicecandidate = (e) => {
        if (e.candidate)
          send(
            {
              type: "ice",
              candidate: e.candidate.candidate,
              sdpMid: e.candidate.sdpMid,
              sdpMLineIndex: e.candidate.sdpMLineIndex,
            },
            peerId,
          );
      };
      pc.ontrack = (e) => {
        const stream = e.streams[0];
        if (!stream) return;
        setRemotes((prev) =>
          prev.some((r) => r.id === peerId) ? prev : [...prev, { id: peerId, stream }],
        );
      };
      pc.onconnectionstatechange = () => {
        if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
          peers.current.delete(peerId);
          setRemotes((prev) => prev.filter((r) => r.id !== peerId));
        }
      };
      peers.current.set(peerId, pc);
      return pc;
    };

    const handle = async (from: string, payload: CallPayload) => {
      if (payload.type === "join") {
        const pc = makePeer(from);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await send({ type: "offer", sdp: offer.sdp ?? "" }, from);
      } else if (payload.type === "offer") {
        const pc = makePeer(from);
        await pc.setRemoteDescription({ type: "offer", sdp: payload.sdp ?? "" });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await send({ type: "answer", sdp: answer.sdp ?? "" }, from);
      } else if (payload.type === "answer") {
        const pc = peers.current.get(from);
        if (pc && !pc.currentRemoteDescription)
          await pc.setRemoteDescription({ type: "answer", sdp: payload.sdp ?? "" });
      } else if (payload.type === "ice") {
        const pc = peers.current.get(from);
        if (pc && payload.candidate)
          await pc
            .addIceCandidate({
              candidate: payload.candidate,
              sdpMid: payload.sdpMid ?? null,
              sdpMLineIndex: payload.sdpMLineIndex ?? null,
            })
            .catch(() => {});
      } else if (payload.type === "leave") {
        peers.current.get(from)?.close();
        peers.current.delete(from);
        setRemotes((prev) => prev.filter((r) => r.id !== from));
      }
    };

    const loop = async () => {
      if (stopped) return;
      try {
        const rows = await pollFn({ data: { callId, ...(since.current ? { since: since.current } : {}) } });
        for (const row of rows) {
          since.current = row.created_at;
          await handle(row.from_user, row.payload);
        }
      } catch {
        /* keep polling */
      }
      timer = setTimeout(loop, 1500);
    };

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: kind === "video",
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStream.current = stream;
        if (localVideo.current) localVideo.current.srcObject = stream;
        setReady(true);
        since.current = new Date(Date.now() - 15000).toISOString();
        await send({ type: "join" });
        loop();
      } catch {
        toast.error("Microphone or camera permission is required for calls");
        onLeave();
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      send({ type: "leave" });
      peers.current.forEach((pc) => pc.close());
      peers.current.clear();
      localStream.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callId, kind]);

  const toggleMic = () => {
    const track = localStream.current?.getAudioTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setMicOn(track.enabled);
    }
  };
  const toggleCam = () => {
    const track = localStream.current?.getVideoTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setCamOn(track.enabled);
    }
  };

  return (
    <div className="surface-panel mt-4 p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">
          {kind === "video" ? "Video call" : "Voice call"} ·{" "}
          <span className="font-normal text-muted-foreground">
            {ready ? `${remotes.length + 1} connected` : "connecting…"}
          </span>
        </p>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <video
          ref={localVideo}
          autoPlay
          muted
          playsInline
          className="aspect-video w-full rounded-lg bg-muted object-cover"
        />
        {remotes.map((r) => (
          <RemoteTile key={r.id} stream={r.stream} />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={toggleMic}>
          {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
        </Button>
        {kind === "video" && (
          <Button size="sm" variant="outline" onClick={toggleCam}>
            {camOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
          </Button>
        )}
        <Button size="sm" variant="destructive" onClick={onLeave}>
          <PhoneOff className="mr-1.5 h-4 w-4" /> Leave
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={async () => {
            await endFn({ data: { callId } }).catch(() => {});
            onLeave();
          }}
        >
          End call for everyone
        </Button>
      </div>
    </div>
  );
}

function RemoteTile({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <video ref={ref} autoPlay playsInline className="aspect-video w-full rounded-lg bg-muted object-cover" />
  );
}
