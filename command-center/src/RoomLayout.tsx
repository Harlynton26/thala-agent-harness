import { useState, type ReactNode } from "react";
function wide() {
  return typeof matchMedia === "function" ? matchMedia("(min-width: 1280px)").matches : true;
}
export function useRoomLayout() {
  const [participants, setParticipants] = useState(wide),
    [details, setDetails] = useState(false),
    [participantWidth, setParticipantWidth] = useState(220),
    [detailWidth, setDetailWidth] = useState(240);
  return {
    participants,
    setParticipants,
    details,
    setDetails,
    participantWidth,
    setParticipantWidth,
    detailWidth,
    setDetailWidth,
  };
}
export function RoomLayout({
  layout,
  participants,
  details,
  children,
}: {
  layout: ReturnType<typeof useRoomLayout>;
  participants: ReactNode;
  details: ReactNode;
  children: ReactNode;
}) {
  const size = (value: string) => Math.max(180, Math.min(360, Number(value) || 220));
  return (
    <>
      <div className="room-panel-controls">
        <button
          aria-expanded={layout.participants}
          aria-controls="room-participants"
          onClick={() => layout.setParticipants((value) => !value)}
        >
          {layout.participants ? "Hide participants" : "Show participants"}
        </button>
        <button
          aria-expanded={layout.details}
          aria-controls="room-run-details"
          onClick={() => layout.setDetails((value) => !value)}
        >
          {layout.details ? "Hide run details" : "Show run details"}
        </button>
      </div>
      <div
        className="room-workbench"
        style={{
          gridTemplateColumns: [
            layout.participants ? "minmax(180px," + layout.participantWidth + "px)" : "",
            "minmax(360px,1fr)",
            layout.details ? "minmax(180px," + layout.detailWidth + "px)" : "",
          ]
            .filter(Boolean)
            .join(" "),
        }}
      >
        {layout.participants && (
          <aside id="room-participants" className="room-side" aria-label="Participants">
            <h2>Participants</h2>
            {participants}
            <label className="panel-size">
              Participant panel width
              <input
                type="range"
                min="180"
                max="360"
                step="20"
                value={layout.participantWidth}
                onChange={(event) => layout.setParticipantWidth(size(event.target.value))}
              />
            </label>
          </aside>
        )}
        <div className="room-conversation">{children}</div>
        {layout.details && (
          <aside id="room-run-details" className="room-side" aria-label="Run details">
            <h2>Run details</h2>
            {details}
            <label className="panel-size">
              Run-detail panel width
              <input
                type="range"
                min="180"
                max="360"
                step="20"
                value={layout.detailWidth}
                onChange={(event) => layout.setDetailWidth(size(event.target.value))}
              />
            </label>
          </aside>
        )}
      </div>
    </>
  );
}
