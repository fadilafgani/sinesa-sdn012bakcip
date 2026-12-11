export interface ParticipantIdentityLike {
  student_full_name?: string | null;
  display_name?: string | null;
}

/**
 * Resolve the student's authoritative real name first, falling back to display_name (guests/legacy).
 */
export function getParticipantRealName(
  participant?: ParticipantIdentityLike | null,
  fallbackRealName?: string | null
): string {
  const real = fallbackRealName?.trim() || participant?.student_full_name?.trim() || '';
  if (real) return real;
  return participant?.display_name?.trim() || 'Peserta';
}

/**
 * Return the secondary nickname/display_name only when a distinct real name exists.
 */
export function getParticipantNickname(
  participant?: ParticipantIdentityLike | null,
  resolvedRealName?: string | null
): string | null {
  const real = resolvedRealName?.trim() || participant?.student_full_name?.trim() || '';
  const nick = participant?.display_name?.trim() || '';
  if (real && nick && nick !== real) {
    return nick;
  }
  return null;
}
