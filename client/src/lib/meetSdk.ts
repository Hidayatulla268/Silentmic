import { meet, type MeetSidePanelClient } from '@googleworkspace/meet-addons/meet.addons';

const CLOUD_PROJECT_NUMBER =
  (import.meta.env.VITE_GOOGLE_CLOUD_PROJECT_NUMBER as string | undefined) || '000000000000';

export interface MeetContextResult {
  inMeet: boolean;
  meetingId?: string;
  meetingCode?: string;
  roomCodeFromState?: string;
  sidePanelClient?: MeetSidePanelClient;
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
