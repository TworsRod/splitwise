// PayNow QR (SGQR format, EMVCo): built on the phone, nothing is sent anywhere.
const tlv = (id: string, v: string) => id + String(v.length).padStart(2, "0") + v;

export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** "9123 4567" or "+65 9123 4567" -> "+6591234567" (null if it isn't a Singapore mobile number). */
export function normaliseMobile(input: string): string | null {
  const d = input.replace(/[\s-]/g, "").replace(/^\+?65/, "");
  return /^[89]\d{7}$/.test(d) ? `+65${d}` : null;
}

export function paynowPayload(mobile: string, amountCents: number, reference: string): string {
  const account = tlv("00", "SG.PAYNOW") + tlv("01", "0") + tlv("02", mobile) + tlv("03", "0");
  const body =
    tlv("00", "01") + tlv("01", "12") + tlv("26", account) + tlv("52", "0000") + tlv("53", "702") +
    tlv("54", (amountCents / 100).toFixed(2)) + tlv("58", "SG") + tlv("59", "NA") + tlv("60", "Singapore") +
    tlv("62", tlv("01", reference.replace(/[^\w ]/g, "").slice(0, 20) || "Trip"));
  return body + "6304" + crc16(body + "6304");
}
