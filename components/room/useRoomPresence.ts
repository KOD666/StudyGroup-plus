"use client";

import { useEffect, useState } from "react";
import { Room, RoomEvent, type Participant } from "livekit-client";

export interface Seat {
  identity: string;
  name: string;
  isLocal: boolean;
  speaking: boolean;
  micOn: boolean;
}

const EVENTS = [
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.ParticipantNameChanged,
  RoomEvent.ActiveSpeakersChanged,
  RoomEvent.TrackPublished,
  RoomEvent.TrackUnpublished,
  RoomEvent.LocalTrackPublished,
  RoomEvent.LocalTrackUnpublished,
  RoomEvent.TrackMuted,
  RoomEvent.TrackUnmuted,
] as const;

/** Seats for everyone actually connected to the LiveKit room. */
export function useRoomPresence(room: Room | null): Seat[] {
  const [seats, setSeats] = useState<Seat[]>([]);

  useEffect(() => {
    if (!room) {
      setSeats([]);
      return;
    }
    const seat = (p: Participant, isLocal: boolean): Seat => ({
      identity: p.identity,
      name: p.name || p.identity || "Member",
      isLocal,
      speaking: p.isSpeaking,
      micOn: p.isMicrophoneEnabled,
    });
    const sync = () =>
      setSeats([
        seat(room.localParticipant, true),
        ...Array.from(room.remoteParticipants.values(), (p) => seat(p, false)),
      ]);
    sync();
    EVENTS.forEach((e) => room.on(e, sync));
    return () => {
      EVENTS.forEach((e) => room.off(e, sync));
    };
  }, [room]);

  return seats;
}
