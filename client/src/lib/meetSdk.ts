import {
  meet,
  type MeetMainStageClient,
  type MeetSidePanelClient,
} from '@googleworkspace/meet-addons/meet.addons';

const CLOUD_PROJECT_NUMBER =
  (import.meta.env.VITE_GOOGLE_CLOUD_PROJECT_NUMBER as string | undefined) || '000000000000';

export interface MeetContextResult {
  inMeet: boolean;
  meetingId?: string;
  meetingCode?: string;
  roomCodeFromState?: string;
  sidePanelClient?: MeetSidePanelClient;
  mainStageClient?: MeetMainStageClient;
  error?: string;
}

function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function initMeetSidePanel(): Promise<MeetContextResult> {
  if (!isInsideIframe()) {
    return { inMeet: false };
  }

  try {
    const session = await meet.addon.createAddonSession({
      cloudProjectNumber: CLOUD_PROJECT_NUMBER,
    });
    const sidePanelClient = await session.createSidePanelClient();
    const meetingInfo = await sidePanelClient.getMeetingInfo();

    let roomCodeFromState: string | undefined;
    try {
      const state = await sidePanelClient.getActivityStartingState();
      if (state.additionalData) {
        const parsed = JSON.parse(state.additionalData) as { roomCode?: string };
        roomCodeFromState = parsed.roomCode;
      }
    } catch {
      // No active starting state yet
    }

    return {
      inMeet: true,
      meetingId: meetingInfo.meetingId,
      meetingCode: meetingInfo.meetingCode,
      roomCodeFromState,
      sidePanelClient,
    };
  } catch (err) {
    return {
      inMeet: false,
      error: err instanceof Error ? err.message : 'Google Meet SDK unavailable outside Meet iframe',
    };
  }
}

export async function initMeetMainStage(): Promise<MeetContextResult> {
  if (!isInsideIframe()) {
    return { inMeet: false };
  }

  try {
    const session = await meet.addon.createAddonSession({
      cloudProjectNumber: CLOUD_PROJECT_NUMBER,
    });
    const mainStageClient = await session.createMainStageClient();
    const meetingInfo = await mainStageClient.getMeetingInfo();

    let roomCodeFromState: string | undefined;
    try {
      const state = await mainStageClient.getActivityStartingState();
      if (state.additionalData) {
        const parsed = JSON.parse(state.additionalData) as { roomCode?: string };
        roomCodeFromState = parsed.roomCode;
      }
    } catch {
      // No starting state provided
    }

    return {
      inMeet: true,
      meetingId: meetingInfo.meetingId,
      meetingCode: meetingInfo.meetingCode,
      roomCodeFromState,
      mainStageClient,
    };
  } catch (err) {
    return {
      inMeet: false,
      error: err instanceof Error ? err.message : 'Google Meet SDK unavailable outside Meet iframe',
    };
  }
}

export async function launchMainStageActivity(
  sidePanelClient: MeetSidePanelClient,
  roomCode: string,
): Promise<void> {
  const origin = window.location.origin;
  const normalized = roomCode.toUpperCase();
  await sidePanelClient.startActivity({
    mainStageUrl: `${origin}/meet/main-stage?room=${encodeURIComponent(normalized)}`,
    sidePanelUrl: `${origin}/meet/side-panel?room=${encodeURIComponent(normalized)}`,
    additionalData: JSON.stringify({ roomCode: normalized }),
  });
}
