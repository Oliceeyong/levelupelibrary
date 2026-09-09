import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";
import { toast } from "sonner";
import {
  pollDmSignals,
  sendDmSignal,
  updateDmCall,
  type DmSignal,
} from "@/lib/community.functions";
import { Button } from "@/components/ui/button";

const ICE = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };

type Props = {
  callId: string;
  kind: "audio" | "video";
  isCaller: boolean;
  peerName: string;
  status: string;
  onEnded: () => void;
};

/**
 * One-to-one browser-to-browser call (WebRTC) with database signalling.
 * Works on most home/office networks; very restrictive corporate networks
 * would additionally need a TURN relay server to be configured.
 */
export function DirectCall({ callId, kind, isCaller, peerName, status, onEnded }: Props) {
  const signalFn = useServerFn(sendDmSignal);
  const pollFn = useServerFn(pollDmSignals);
  const updateFn = useServerFn(updateDmCall);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<HTMLVideoElement | null>(null);
  const remoteRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sinceRef = useRef<string | undefined>(undefined);
  const [state, setState] = useState<string>(isCaller ? "Calling…" : "Ringing…");
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(kind === "video");

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    async function start() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: kind === "video",
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (localRef.current) localRef.current.srcObject = stream;

        const pc = new RTCPeerConnection(ICE);
        pcRef.current = pc;
        stream.getTracks().forEach((t) => pc.addTrack(t, stream));

        pc.ontrack = (e) => {
          if (remoteRef.current && e.streams[0]) remoteRef.current.srcObject = e.streams[0];
        };
        pc.onicecandidate = (e) => {
          if (e.candidate) {
            void signalFn({
              data: {
                callId,
                payload: {
                  type: "ice",
                  candidate: e.candidate.candidate,
                  sdpMid: e.candidate.sdpMid,
                  sdpMLineIndex: e.candidate.sdpMLineIndex,
                },
              },
            });
          }
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === "connected") {
            setState("Connected");
            void updateFn({ data: { callId, status: "connected" } });
          }
          if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
            setState("Call ended");
          }
        };

        if (isCaller) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await signalFn({ data: { callId, payload: { type: "offer", sdp: offer.sdp ?? "" } } });
        }

        timer = setInterval(async () => {
          const rows = await pollFn({
            data: sinceRef.current ? { callId, since: sinceRef.current } : { callId },
          });
          for (const row of rows) {
            sinceRef.current = row.created_at;
            const payload = row.payload as DmSignal;
            try {
              if (payload.type === "offer" && !isCaller) {
                await pc.setRemoteDescription({ type: "offer", sdp: payload.sdp ?? "" });
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await signalFn({
                  data: { callId, payload: { type: "answer", sdp: answer.sdp ?? "" } },
                });
                setState("Connecting…");
              } else if (payload.type === "answer" && isCaller) {
                await pc.setRemoteDescription({ type: "answer", sdp: payload.sdp ?? "" });
                setState("Connecting…");
              } else if (payload.type === "ice" && payload.candidate) {
                await pc.addIceCandidate({
                  candidate: payload.candidate,
                  sdpMid: payload.sdpMid ?? null,
                  sdpMLineIndex: payload.sdpMLineIndex ?? null,
                });
              }
            } catch {
              /* out-of-order signals are ignored */
            }
          }
        }, 1500);
      } catch {
        toast.error("We could not access your microphone or camera");
        onEnded();
      }
    }

    void start();
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      pcRef.current?.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callId]);

  async function hangUp() {
    await updateFn({ data: { callId, status: "ended" } });
    onEnded();
  }

  return (
    <div className="surface-panel mt-3 space-y-3 p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-semibold">
            {kind === "video" ? "Video call" : "Audio call"} with {peerName}
          </p>
          <p className="text-xs text-muted-foreground">
            {status === "connected" ? "Connected" : state}
          </p>
        </div>
        <Button size="sm" variant="destructive" onClick={hangUp}>
          <PhoneOff className="mr-1.5 h-4 w-4" /> End
        </Button>
      </div>

      <div className={kind === "video" ? "grid gap-2 sm:grid-cols-2" : "hidden"}>
        <video ref={localRef} autoPlay muted playsInline className="w-full rounded-lg bg-muted" />
        <video ref={remoteRef} autoPlay playsInline className="w-full rounded-lg bg-muted" />
      </div>
      {kind === "audio" && (
        <>
          <video ref={localRef} autoPlay muted playsInline className="hidden" />
          <video ref={remoteRef} autoPlay playsInline className="hidden" />
        </>
      )}

      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            const track = streamRef.current?.getAudioTracks()[0];
            if (track) {
              track.enabled = !track.enabled;
              setMicOn(track.enabled);
            }
          }}
        >
          {micOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
        </Button>
        {kind === "video" && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const track = streamRef.current?.getVideoTracks()[0];
              if (track) {
                track.enabled = !track.enabled;
                setCamOn(track.enabled);
              }
            }}
          >
            {camOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
          </Button>
        )}
      </div>
    </div>
  );
}
