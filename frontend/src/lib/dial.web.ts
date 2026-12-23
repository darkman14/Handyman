export async function dial(phone: string): Promise<boolean> {
  try {
    window.location.href = `tel:${phone}`;
    return true;
  } catch {
    return false;
  }
}
