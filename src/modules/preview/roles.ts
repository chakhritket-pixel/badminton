export const previewRoles = {
  player: { email: "player@badminton.th", label: "ผู้เล่น", href: "/" },
  joiner: { email: "joiner@badminton.th", label: "ผู้เล่นคนที่ 2", href: "/matches" },
  owner: { email: "owner@smasharena.th", label: "เจ้าของสนาม", href: "/owner" },
  staff: { email: "staff@smasharena.th", label: "พนักงานเคาน์เตอร์", href: "/owner" },
  admin: { email: "admin@courtbook.th", label: "ผู้ดูแลระบบ", href: "/admin" },
} as const;

export type PreviewRole = keyof typeof previewRoles;
