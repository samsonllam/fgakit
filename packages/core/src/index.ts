export type ObjectRef = { type: string; id: string };
export type SubjectRef = ObjectRef & { relation?: string };
export type Subject = SubjectRef & {
  name: string;
  memberCount?: number;
  /** An http(s) URL or same-origin path for a picture. UIs show initials when it is absent or fails to load. */
  avatarUrl?: string;
};
export type Role = { relation: string; label?: string };
export type DirectGrant = { subject: SubjectRef; relation: string };
export type AccessGrant = { subject: Subject; relation: string } & (
  { source: "direct" } |
  { source: "inherited"; via?: ObjectRef & { name?: string } }
);
export type AccessResult = { grants: AccessGrant[]; incomplete: boolean };
export type AccessStep = {
  object: ObjectRef & { name?: string };
  relation: string;
} & (
  { kind: "direct" } |
  { kind: "computed" } |
  { kind: "inherited"; viaRelation: string }
);
/** Paths are ordered from the requested subject to the requested object and relation. */
export type AccessExplanation = { allowed: boolean; paths: AccessStep[][]; incomplete: boolean };
export type GrantInput = { object: ObjectRef; subject: SubjectRef; relation: string };
/** Replace the subject's direct `from` role with `to` on one object. */
export type RoleChangeInput = { object: ObjectRef; subject: SubjectRef; from: string; to: string };
export type SharePolicy = {
  /** Ordered from least to most privileged. */
  roles: readonly Role[];
  manageRelation: string;
  subjectTypes: readonly string[];
  /** Default true: an actor may grant, change or remove only roles up to the highest role they hold. */
  roleCeiling?: boolean;
  /** Relations exposed through GET /can, in addition to this policy's roles and manage relation. */
  checkRelations?: readonly string[];
  /** Sharing managers may inspect paths for these relations. Empty by default. */
  explainRelations?: readonly string[];
};
export type ShareConfig = Readonly<Record<string, SharePolicy>>;

export function objectKey({ type, id }: ObjectRef): string {
  return `${type}:${id}`;
}
export function subjectType({ type, relation }: SubjectRef): string {
  return relation ? `${type}#${relation}` : type;
}
export function subjectKey(subject: SubjectRef): string {
  return subject.relation ? `${objectKey(subject)}#${subject.relation}` : objectKey(subject);
}
export function isRefPart(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !/[:#*\s\p{Cc}]/u.test(value);
}
export function parseObject(value: unknown): ObjectRef | null {
  if (typeof value !== "string") return null;
  const [type, id, extra] = value.split(":");
  return isRefPart(type) && isRefPart(id) && extra === undefined ? { type, id } : null;
}
export function parseSubjectKey(value: string): SubjectRef | null {
  const [object, relation, extra] = value.split("#");
  const subject = parseObject(object);
  if (!subject || extra !== undefined) return null;
  if (relation === undefined) return subject;
  return isRefPart(relation) ? { ...subject, relation } : null;
}
