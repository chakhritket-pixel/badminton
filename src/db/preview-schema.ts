export function previewSchema(id: string): string {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error("Invalid preview workspace ID");
  return `courtbook_demo_${id}`;
}
