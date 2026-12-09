// Plain-HTML Indonesian email templates. Deliberately no react-email
// dependency: these are short transactional notices (YAGNI for MVP).

export interface EmailContent {
  subject: string;
  html: string;
}

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "long",
  timeZone: "Asia/Jakarta",
});

/** Escapes user/admin-entered text interpolated into HTML bodies. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function layout(body: string): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1f2937;max-width:560px;margin:0 auto;padding:16px">
${body}
<p style="margin-top:24px;color:#6b7280">Salam,<br>Tim RumahPost</p>
</div>`;
}

export function paymentApproved(
  name: string,
  planName: string,
  endsAt: Date,
): EmailContent {
  return {
    subject: `Pembayaran diterima — langganan ${planName} Anda aktif`,
    html: layout(`<p>Halo ${escapeHtml(name)},</p>
<p>Pembayaran Anda telah kami verifikasi. Langganan paket <strong>${escapeHtml(planName)}</strong> Anda kini aktif sampai <strong>${dateFormatter.format(endsAt)}</strong>.</p>
<p>Anda sudah bisa menerbitkan iklan properti Anda sekarang.</p>`),
  };
}

export function paymentRejected(name: string, reason: string): EmailContent {
  return {
    subject: "Bukti pembayaran Anda ditolak",
    html: layout(`<p>Halo ${escapeHtml(name)},</p>
<p>Mohon maaf, bukti pembayaran Anda belum dapat kami terima dengan alasan:</p>
<p style="padding:8px 12px;background:#fef2f2;border-left:3px solid #dc2626"><strong>${escapeHtml(reason)}</strong></p>
<p>Silakan unggah ulang bukti pembayaran yang sesuai melalui halaman Langganan.</p>`),
  };
}

export function subscriptionReminder(
  name: string,
  daysLeft: number,
  endsAt: Date,
): EmailContent {
  return {
    subject: `Langganan Anda berakhir dalam ${daysLeft} hari`,
    html: layout(`<p>Halo ${escapeHtml(name)},</p>
<p>Langganan Anda akan berakhir dalam <strong>${daysLeft} hari</strong>, tepatnya pada <strong>${dateFormatter.format(endsAt)}</strong>.</p>
<p>Perpanjang sekarang melalui halaman Langganan agar iklan Anda tetap tayang.</p>`),
  };
}

export function subscriptionExpired(name: string): EmailContent {
  return {
    subject: "Langganan Anda telah berakhir",
    html: layout(`<p>Halo ${escapeHtml(name)},</p>
<p>Langganan Anda telah berakhir. Iklan yang sedang tayang akan diturunkan otomatis setelah 7 hari tanpa langganan aktif.</p>
<p>Pilih paket baru melalui halaman Langganan untuk terus memasang iklan.</p>`),
  };
}

export function listingsArchived(name: string): EmailContent {
  return {
    subject: "Iklan Anda diturunkan karena langganan berakhir",
    html: layout(`<p>Halo ${escapeHtml(name)},</p>
<p>Karena langganan Anda telah berakhir lebih dari 7 hari, semua iklan Anda yang tayang telah kami turunkan (diarsipkan).</p>
<p>Aktifkan kembali langganan Anda, lalu terbitkan ulang iklan dari dashboard.</p>`),
  };
}
