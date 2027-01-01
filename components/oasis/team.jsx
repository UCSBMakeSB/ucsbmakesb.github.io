"use client";

import { useEffect, useRef, useState } from "react";
import { useOasisParticipant } from "./participant";

const TEAM_CODE_LENGTH = 6;
const TEAM_CODE_PATTERN = /^[A-Z0-9]{6}$/;

async function postTeamAction(payload) {
  const response = await fetch("/api/oasis/team", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Couldn't complete that team action.");
  }
  return data;
}

function isTeamResponse(data) {
  return (
    data?.team &&
    typeof data.team.id === "string" &&
    typeof data.team.name === "string" &&
    Array.isArray(data.team.members)
  );
}

function TeamMembers({ members }) {
  if (!members?.length) {
    return <p className="oasis-team-no-members">No team members yet.</p>;
  }

  return (
    <ul className="oasis-team-members">
      {members.map((member, index) => {
        const initials = `${member.firstName?.trim().slice(0, 1) ?? ""}${
          member.lastName?.trim().slice(0, 1) ?? ""
        }`.toUpperCase();
        return (
          <li
            className="oasis-team-member"
            key={`${member.email ?? "member"}-${index}`}
          >
            <span className="oasis-team-member-avatar" aria-hidden="true">
              {initials}
            </span>
            <span className="oasis-team-member-details">
              <strong>
                {member.firstName} {member.lastName}
              </strong>
              <small>{member.email}</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function TeamCodeFields({ value, onChange, inputsRef }) {
  function setCharacter(index, character) {
    const characters = value.padEnd(TEAM_CODE_LENGTH).split("");
    characters[index] = character;
    onChange(characters.join("").trimEnd());
  }

  function handleChange(index, rawValue) {
    const characters = rawValue.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!characters) {
      setCharacter(index, "");
      return;
    }

    if (characters.length > 1) {
      const pasted = characters.slice(0, TEAM_CODE_LENGTH);
      onChange(pasted);
      inputsRef.current[Math.min(pasted.length - 1, TEAM_CODE_LENGTH - 1)]?.focus();
      return;
    }

    setCharacter(index, characters);
    if (index < TEAM_CODE_LENGTH - 1) inputsRef.current[index + 1]?.focus();
  }

  function handleKeyDown(event, index) {
    if (event.key === "Backspace" && !value[index]?.trim() && index > 0) {
      event.preventDefault();
      inputsRef.current[index - 1]?.focus();
      return;
    }
    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      inputsRef.current[index - 1]?.focus();
    }
    if (event.key === "ArrowRight" && index < TEAM_CODE_LENGTH - 1) {
      event.preventDefault();
      inputsRef.current[index + 1]?.focus();
    }
  }

  function handlePaste(event) {
    event.preventDefault();
    const pasted = event.clipboardData
      .getData("text")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, TEAM_CODE_LENGTH);
    onChange(pasted);
    if (pasted) {
      inputsRef.current[Math.min(pasted.length - 1, TEAM_CODE_LENGTH - 1)]?.focus();
    }
  }

  return (
    <div
      className="oasis-team-code-fields"
      role="group"
      aria-labelledby="oasis-team-code-label"
    >
      {Array.from({ length: TEAM_CODE_LENGTH }, (_, index) => (
        <input
          key={index}
          ref={(element) => {
            inputsRef.current[index] = element;
          }}
          type="text"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={1}
          value={value[index]?.trim() ? value[index] : ""}
          aria-label={`Team code character ${index + 1}`}
          onChange={(event) => handleChange(index, event.currentTarget.value)}
          onKeyDown={(event) => handleKeyDown(event, index)}
          onPaste={handlePaste}
          onFocus={(event) => event.currentTarget.select()}
        />
      ))}
    </div>
  );
}

function TeamCode({ code }) {
  return (
    <output className="oasis-team-code" aria-label={`Team code ${code}`}>
      {code}
    </output>
  );
}

export default function OasisTeam() {
  const { participant, setParticipant } = useOasisParticipant();
  const [mode, setMode] = useState("choose");
  const [teamName, setTeamName] = useState("");
  const [teamCode, setTeamCode] = useState("");
  const [teamPreview, setTeamPreview] = useState(null);
  const [currentTeam, setCurrentTeam] = useState(null);
  const [inviteCode, setInviteCode] = useState("");
  const [inviteExpiresAt, setInviteExpiresAt] = useState(null);
  const [feedback, setFeedback] = useState("");
  const [teamError, setTeamError] = useState("");
  const [teamMessage, setTeamMessage] = useState("");
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [typedTeamName, setTypedTeamName] = useState("");
  const [leaveError, setLeaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingTeam, setLoadingTeam] = useState(false);
  const codeInputs = useRef([]);

  useEffect(() => {
    if (!participant.teamId || mode !== "choose") return undefined;

    let active = true;
    async function loadCurrentTeam() {
      setLoadingTeam(true);
      setTeamError("");
      try {
        const response = await fetch("/api/oasis/team", { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || "Couldn't load your team.");
        }
        if (!isTeamResponse(data)) {
          throw new Error("The team response was invalid.");
        }
        if (!active) return;
        setCurrentTeam(data.team);
        setInviteCode(data.team.teamCode ?? "");
        setInviteExpiresAt(data.team.expiresAt ?? null);
        setMode("current");
      } catch (error) {
        console.error("OASIS team load failed:", error);
        if (active) {
          setTeamError(
            error instanceof Error ? error.message : "Couldn't load your team.",
          );
          setMode("current");
        }
      } finally {
        if (active) setLoadingTeam(false);
      }
    }

    loadCurrentTeam();
    return () => {
      active = false;
    };
  }, [mode, participant.teamId]);

  function selectMode(nextMode) {
    setMode((current) => (current === nextMode ? "choose" : nextMode));
    setFeedback("");
    setTeamError("");
    setTeamMessage("");
    setTeamPreview(null);
  }

  function updateParticipantTeam(team) {
    setCurrentTeam(team);
    setParticipant((current) => ({
      ...current,
      teamId: team.id,
      teamName: team.name,
    }));
  }

  async function createTeam(event) {
    event.preventDefault();
    setBusy(true);
    setFeedback("");
    try {
      const data = await postTeamAction({
        action: "create",
        name: teamName,
      });
      if (
        !isTeamResponse(data) ||
        typeof data.teamCode !== "string" ||
        !TEAM_CODE_PATTERN.test(data.teamCode)
      ) {
        throw new Error("The team creation response was invalid.");
      }
      updateParticipantTeam(data.team);
      setInviteCode(data.teamCode);
      setInviteExpiresAt(data.expiresAt ?? null);
      setMode("created");
    } catch (error) {
      console.error("OASIS team creation failed:", error);
      setFeedback(
        error instanceof Error ? error.message : "Couldn't create your team.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function lookupTeam(event) {
    event.preventDefault();
    setBusy(true);
    setFeedback("");
    setTeamPreview(null);
    try {
      const data = await postTeamAction({ action: "lookup", teamCode });
      if (!isTeamResponse(data)) {
        throw new Error("The team lookup response was invalid.");
      }
      setTeamPreview(data.team);
    } catch (error) {
      console.error("OASIS team code lookup failed:", error);
      setFeedback(
        error instanceof Error ? error.message : "Couldn't look up that code.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function joinTeam() {
    setBusy(true);
    setFeedback("");
    try {
      const data = await postTeamAction({ action: "join", teamCode });
      if (!isTeamResponse(data)) {
        throw new Error("The team join response was invalid.");
      }
      updateParticipantTeam(data.team);
      setInviteCode("");
      setMode("joined");
    } catch (error) {
      console.error("OASIS team join failed:", error);
      setFeedback(
        error instanceof Error ? error.message : "Couldn't join that team.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function regenerateCode() {
    setBusy(true);
    setTeamError("");
    try {
      const data = await postTeamAction({ action: "regenerate" });
      if (
        typeof data.teamCode !== "string" ||
        !TEAM_CODE_PATTERN.test(data.teamCode)
      ) {
        throw new Error("The team code response was invalid.");
      }
      setInviteCode(data.teamCode);
      setInviteExpiresAt(data.expiresAt ?? null);
    } catch (error) {
      console.error("OASIS team code generation failed:", error);
      setTeamError(
        error instanceof Error
          ? error.message
          : "Couldn't generate a team code.",
      );
    } finally {
      setBusy(false);
    }
  }

  function openLeaveDialog() {
    setTypedTeamName("");
    setLeaveError("");
    setLeaveDialogOpen(true);
  }

  function closeLeaveDialog() {
    if (busy) return;
    setLeaveDialogOpen(false);
    setTypedTeamName("");
    setLeaveError("");
  }

  async function confirmLeaveTeam(event) {
    event.preventDefault();
    if (!currentTeam || typedTeamName !== currentTeam.name) return;

    setBusy(true);
    setLeaveError("");
    try {
      const data = await postTeamAction({
        action: "leave",
        teamName: typedTeamName,
      });
      if (
        !["left", "disbanded"].includes(data?.status) ||
        data?.teamName !== currentTeam.name
      ) {
        throw new Error("The team leave response was invalid.");
      }

      setParticipant((current) => ({
        ...current,
        teamId: null,
        teamName: null,
      }));
      setCurrentTeam(null);
      setInviteCode("");
      setInviteExpiresAt(null);
      setMode("choose");
      setTeamMessage(
        data.status === "disbanded"
          ? `Your team "${data.teamName}" was disbanded.`
          : `You left "${data.teamName}".`,
      );
      setLeaveDialogOpen(false);
      setTypedTeamName("");
    } catch (error) {
      console.error("OASIS leave team failed:", error);
      setLeaveError(
        error instanceof Error
          ? error.message
          : "Couldn't update your team membership.",
      );
    } finally {
      setBusy(false);
    }
  }

  function cancelJoin() {
    setTeamPreview(null);
    setTeamCode("");
    setFeedback("");
  }

  return (
    <section className="oasis-team" aria-labelledby="oasis-team-title">
      <h1 id="oasis-team-title">Team</h1>
      {participant.teamId ? (
        <AssignedTeam
          mode={mode}
          loading={loadingTeam}
          error={teamError}
          team={currentTeam}
          teamCode={inviteCode}
          expiresAt={inviteExpiresAt}
          busy={busy}
          onRegenerateCode={regenerateCode}
          onLeave={openLeaveDialog}
        />
      ) : (
        <>
          {teamMessage && (
            <p className="oasis-profile-feedback is-success" role="status">
              {teamMessage}
            </p>
          )}
          <p className="oasis-intro oasis-team-intro">
            Team formation details will be added here.
          </p>
          <div
            className={`oasis-team-actions ${
              mode === "choose" ? "" : "is-expanded"
            }`}
          >
            <button
              className={`oasis-team-choice ${
                mode === "create" ? "is-selected" : ""
              } ${mode === "join" ? "is-hidden" : ""}`}
              type="button"
              aria-expanded={mode === "create"}
              aria-controls="oasis-create-team-panel"
              onClick={() => selectMode("create")}
            >
              Create a team
            </button>
            <button
              className={`oasis-team-choice ${
                mode === "join" ? "is-selected" : ""
              } ${mode === "create" ? "is-hidden" : ""}`}
              type="button"
              aria-expanded={mode === "join"}
              aria-controls="oasis-join-team-panel"
              onClick={() => selectMode("join")}
            >
              Join a team
            </button>
            {mode === "create" && (
              <div
                className="oasis-team-action-panel"
                id="oasis-create-team-panel"
              >
                <h2>Create a team</h2>
                <p>
                  Team formation details will be added here.
                </p>
                <form className="oasis-team-form" onSubmit={createTeam}>
                  <label
                    className="oasis-profile-field"
                    htmlFor="oasis-team-name"
                  >
                    <span>Team name</span>
                    <input
                      id="oasis-team-name"
                      name="teamName"
                      type="text"
                      maxLength={100}
                      autoComplete="off"
                      value={teamName}
                      onChange={(event) =>
                        setTeamName(event.currentTarget.value)
                      }
                    />
                  </label>
                  {feedback && (
                    <p className="oasis-profile-feedback is-error" role="alert">
                      {feedback}
                    </p>
                  )}
                  <div className="oasis-team-form-actions">
                    <button
                      className="oasis-submit oasis-profile-submit"
                      type="submit"
                      disabled={busy || !teamName.trim()}
                    >
                      {busy ? "Creating..." : "Confirm team creation"}
                    </button>
                    <button
                      className="oasis-team-cancel"
                      type="button"
                      onClick={() => selectMode("create")}
                    >
                      Back
                    </button>
                  </div>
                </form>
              </div>
            )}
            {mode === "join" && (
              <div
                className="oasis-team-action-panel"
                id="oasis-join-team-panel"
              >
                <h2>Join a team</h2>
                <form className="oasis-team-form" onSubmit={lookupTeam}>
                  <div className="oasis-profile-field">
                    <span id="oasis-team-code-label">
                      Enter your 6-character team code
                    </span>
                    <TeamCodeFields
                      value={teamCode}
                      onChange={setTeamCode}
                      inputsRef={codeInputs}
                    />
                  </div>
                  {feedback && (
                    <p className="oasis-profile-feedback is-error" role="alert">
                      {feedback}
                    </p>
                  )}
                  <div className="oasis-team-form-actions">
                    <button
                      className="oasis-submit oasis-profile-submit"
                      type="submit"
                      disabled={
                        busy || !TEAM_CODE_PATTERN.test(teamCode)
                      }
                    >
                      {busy ? "Checking..." : "Check team code"}
                    </button>
                    <button
                      className="oasis-team-cancel"
                      type="button"
                      onClick={() => selectMode("join")}
                    >
                      Back
                    </button>
                  </div>
                </form>
                {teamPreview && (
                  <div className="oasis-team-confirmation">
                    <p>
                      Are you sure you want to join{" "}
                      <strong className="oasis-team-name-highlight">
                        {teamPreview.name}
                      </strong>
                      ?
                    </p>
                    <TeamMembers members={teamPreview.members} />
                    <div className="oasis-team-form-actions">
                      <button
                        className="oasis-submit oasis-profile-submit"
                        type="button"
                        disabled={busy}
                        onClick={joinTeam}
                      >
                        {busy ? "Joining..." : "Join team"}
                      </button>
                      <button
                        className="oasis-team-cancel"
                        type="button"
                        disabled={busy}
                        onClick={cancelJoin}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
      <LeaveTeamDialog
        open={leaveDialogOpen && Boolean(currentTeam)}
        team={currentTeam}
        typedName={typedTeamName}
        error={leaveError}
        busy={busy}
        onTypedNameChange={setTypedTeamName}
        onCancel={closeLeaveDialog}
        onConfirm={confirmLeaveTeam}
      />
    </section>
  );
}

function AssignedTeam({
  mode,
  loading,
  error,
  team,
  teamCode,
  expiresAt,
  busy,
  onRegenerateCode,
  onLeave,
}) {
  if (loading) {
    return (
      <p className="oasis-profile-feedback" role="status">
        Loading your team...
      </p>
    );
  }
  if (error) {
    return (
      <p className="oasis-profile-feedback is-error" role="alert">
        {error}
      </p>
    );
  }
  if (!team) return null;

  return (
    <div className="oasis-team-current">
      {mode === "created" && (
        <p className="oasis-team-success" role="status">
          Your team{" "}
          <strong className="oasis-team-name-highlight">{team.name}</strong>{" "}
          is ready.
        </p>
      )}
      {mode === "joined" && (
        <p className="oasis-team-success" role="status">
          Welcome to{" "}
          <strong className="oasis-team-name-highlight">{team.name}</strong>!
        </p>
      )}
      {mode === "current" && (
        <>
          <h2 className="oasis-team-current-name">{team.name}</h2>
          <p className="oasis-intro">Your team members</p>
        </>
      )}
      {team.isCreator && teamCode && <TeamCode code={teamCode} />}
      {team.isCreator && teamCode && (
        <p className="oasis-team-share-code">
          Share this code with teammates so they can join.
          {expiresAt && (
            <span>
              {" "}
              It expires {new Date(expiresAt).toLocaleString()}.
            </span>
          )}
        </p>
      )}
      {team.isCreator && !teamCode && (
        <div className="oasis-team-regenerate">
          <p>
            {team.codeExpired
              ? "Your team code has expired."
              : "Your team does not have an active invite code."}
          </p>
          <button
            className="oasis-submit oasis-profile-submit"
            type="button"
            disabled={busy}
            onClick={onRegenerateCode}
          >
            {busy ? "Generating..." : "Generate a new team code"}
          </button>
        </div>
      )}
      <TeamMembers members={team.members} />
      {team.members.length > 0 && (
        <button
          className="oasis-team-danger"
          type="button"
          onClick={onLeave}
        >
          {team.members.length === 1 ? "Disband team" : "Leave team"}
        </button>
      )}
    </div>
  );
}

function LeaveTeamDialog({
  open,
  team,
  typedName,
  error,
  busy,
  onTypedNameChange,
  onCancel,
  onConfirm,
}) {
  const dialogRef = useRef(null);
  const isDisband = team?.members.length === 1;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector("input")?.focus();
    } else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="oasis-team-modal"
      aria-labelledby="oasis-team-modal-title"
      aria-describedby="oasis-team-modal-description"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      {team && (
        <form className="oasis-team-modal-content" onSubmit={onConfirm}>
          <h2 id="oasis-team-modal-title">
            {isDisband ? "Disband this team?" : "Leave this team?"}
          </h2>
          <p id="oasis-team-modal-description">
            {isDisband
              ? "This will delete the team and its invite code."
              : "You will be removed from this team."}
          </p>
          <label className="oasis-profile-field" htmlFor="oasis-team-confirm-name">
            <span>
              Type <strong>{team.name}</strong> exactly to confirm.
            </span>
            <input
              id="oasis-team-confirm-name"
              type="text"
              autoComplete="off"
              value={typedName}
              onChange={(event) => onTypedNameChange(event.currentTarget.value)}
            />
          </label>
          {error && (
            <p className="oasis-profile-feedback is-error" role="alert">
              {error}
            </p>
          )}
          <div className="oasis-team-form-actions">
            <button
              className="oasis-team-danger"
              type="submit"
              disabled={busy || typedName !== team.name}
            >
              {busy
                ? isDisband
                  ? "Disbanding..."
                  : "Leaving..."
                : isDisband
                  ? "Confirm disband"
                  : "Confirm leave"}
            </button>
            <button
              className="oasis-team-cancel"
              type="button"
              disabled={busy}
              onClick={onCancel}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
