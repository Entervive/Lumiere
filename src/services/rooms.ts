import { RoomMediaInfo, RoomPlaybackState, SubtitleSidecar } from '../types';

export interface CreateRoomPayload {
  hostName: string;
  hostSessionId?: string;
  initialPositionSec: number;
  isPlaying: boolean;
  media: {
    sourceKind: 'drive' | 'url';
    title: string;
    subtitleLabel?: string;
    fileId?: string;
    mimeType?: string;
    durationSec: number;
    directUrl?: string;
    isHls?: boolean;
    hasThumbnail?: boolean;
    subtitles?: SubtitleSidecar[];
  };
}

export interface CreateRoomResponse {
  roomId: string;
  hostSecret: string;
  invitePath: string;
  hostName: string;
  media: RoomMediaInfo;
  playback: RoomPlaybackState;
}

export interface PublicRoomResponse {
  roomId: string;
  hostName: string;
  memberCount: number;
  media: RoomMediaInfo;
  playback: RoomPlaybackState;
  serverNow: number;
}

export async function createWatchRoom(payload: CreateRoomPayload): Promise<CreateRoomResponse> {
  const res = await fetch('/api/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let msg = 'Unable to create Watch Together room.';
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // keep default
    }
    throw new Error(msg);
  }
  return (await res.json()) as CreateRoomResponse;
}

export async function fetchWatchRoom(roomId: string): Promise<PublicRoomResponse> {
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId.toUpperCase())}`);
  if (!res.ok) {
    let msg = 'This Watch Together room was not found or has ended.';
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // keep default
    }
    throw new Error(msg);
  }
  return (await res.json()) as PublicRoomResponse;
}

export async function closeWatchRoom(roomId: string, hostSecret: string): Promise<void> {
  try {
    await fetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${hostSecret}` },
    });
  } catch {
    // ignore cleanup errors
  }
}

export function getRoomsWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/rooms`;
}
