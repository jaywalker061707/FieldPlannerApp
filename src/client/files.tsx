"use client";

import { useEffect, useState } from "react";
import { customerFiles } from "@/lib/shared/timeline";
import type { Customer, FileRef } from "@/lib/shared/types";
import { custById, uid } from "./model";
import { getDb, localFile, queueFile, save, useStore } from "./store";
import { ModalTitle, useModal } from "./ui";

export const FILE_ACCEPT = "image/*,application/pdf,.heic,.heif,.xlsx,.xls,.csv,.doc,.docx,.txt,.rtf";
const MAX_UPLOAD = 4 * 1024 * 1024;

const extOf = (name: string) => (/\.([a-z0-9]+)$/i.exec(name || "")?.[1] || "").toLowerCase();

export function fileIcon(ext: string) {
  if (["jpg", "jpeg", "png", "gif", "webp", "heic", "heif"].includes(ext)) return "📷";
  if (ext === "pdf") return "📄";
  if (["xlsx", "xls", "csv"].includes(ext)) return "📊";
  if (["doc", "docx", "rtf"].includes(ext)) return "📝";
  if (ext === "txt") return "📃";
  return "📎";
}

/** Photos are shrunk to 1400 px like before, so they're quick to send on weak signal. */
function downscale(file: File, max = 1400, q = 0.8): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const sc = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * sc);
      c.height = Math.round(img.height * sc);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/jpeg", q);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

/**
 * Adds files to a customer. The file is kept on this device and sent in
 * the background, so this works with no signal too.
 */
export async function addFilesToCustomer(customerId: string, files: File[]) {
  for (const file of files) {
    let blob: Blob = file;
    let ext = extOf(file.name) || "bin";
    if (file.type.startsWith("image/")) {
      try {
        blob = await downscale(file);
        ext = "jpg";
      } catch {
        alert(`Couldn't read ${file.name} as a photo on this device.`);
        continue;
      }
    }
    if (blob.size > MAX_UPLOAD) {
      alert(`${file.name} is over 4 MB, which is too big to store. Try a smaller copy.`);
      continue;
    }
    const id = uid();
    await queueFile({ id, customerId, name: file.name, ext, blob });
    const c = custById(getDb(), customerId);
    if (!c) continue;
    const ref: FileRef = { id, name: file.name, ext, size: blob.size, addedAt: Date.now() };
    save<Customer>("customers", { ...c, files: [...(c.files || []), ref] });
  }
}

export function CustomerFiles({ customerId }: { customerId: string }) {
  const { db } = useStore();
  const modal = useModal();
  const c = custById(db, customerId);
  if (!c) return null;
  const files = customerFiles(c);
  const removeFile = (f: FileRef) => {
    if (!confirm("Remove this file from the customer? (A copy is kept in the backup.)")) return;
    if (f.legacy) save<Customer>("customers", { ...c, billFile: "" });
    else save<Customer>("customers", { ...c, files: (c.files || []).filter((x) => x.id !== f.id) });
  };
  return (
    <>
      <ModalTitle>{c.name} — files</ModalTitle>
      {c.billLink && (
        <div className="row" style={{ marginBottom: 10 }}>
          <a href={c.billLink} target="_blank" rel="noopener" style={{ color: "var(--teal)", fontWeight: 600 }}>
            🔗 {c.billLink}
          </a>
        </div>
      )}
      {files.length ? (
        files.map((f) => (
          <div key={f.id} className="row" style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}>
            <span style={{ fontSize: "1.3rem" }}>{fileIcon(f.ext)}</span>
            <div className="grow" style={{ cursor: "pointer", minWidth: 0 }} onClick={() => modal.open(<FileViewer file={f} back={customerId} />)}>
              <div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{f.name}</div>
              {f.size ? <div className="muted small">{(f.size / 1024).toFixed(0)} KB</div> : null}
            </div>
            <button className="ghost" style={{ flex: "none" }} onClick={() => modal.open(<FileViewer file={f} back={customerId} />)}>
              View
            </button>
            <button className="danger" style={{ flex: "none" }} onClick={() => removeFile(f)} aria-label="Remove file">
              ✕
            </button>
          </div>
        ))
      ) : (
        <div className="empty">No files yet.</div>
      )}
      <label className="primary" style={{ display: "block", textAlign: "center", marginTop: 12, background: "var(--teal)", color: "#fff", borderRadius: 10, padding: 12, textTransform: "none", fontSize: "1rem" }}>
        ＋ Add file(s)
        <input
          type="file"
          multiple
          accept={FILE_ACCEPT}
          style={{ display: "none" }}
          onChange={(e) => {
            const list = [...(e.target.files || [])];
            e.target.value = "";
            void addFilesToCustomer(customerId, list);
          }}
        />
      </label>
    </>
  );
}

function FileViewer({ file, back }: { file: FileRef; back: string }) {
  const modal = useModal();
  const [url, setUrl] = useState("");
  const [mime, setMime] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let revoked = "";
    (async () => {
      try {
        let blob = await localFile(file.id);
        if (!blob) {
          const res = await fetch(`/api/files/${encodeURIComponent(file.id)}`, { credentials: "same-origin" });
          if (!res.ok) throw new Error(String(res.status));
          blob = await res.blob();
        }
        revoked = URL.createObjectURL(blob);
        setMime(blob.type || "");
        setUrl(revoked);
      } catch {
        setError("Couldn't load the file. It needs a connection the first time you open it.");
      }
    })();
    return () => {
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [file.id]);
  const isImage = mime.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp"].includes(file.ext);
  return (
    <>
      <ModalTitle>{file.name}</ModalTitle>
      {error ? (
        <div className="muted small">{error}</div>
      ) : !url ? (
        <div className="muted small">Loading…</div>
      ) : isImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- a private blob URL, not a static asset
        <img src={url} alt={file.name} style={{ maxWidth: "100%", borderRadius: 10 }} />
      ) : mime === "application/pdf" || file.ext === "pdf" ? (
        <>
          <iframe src={url} title={file.name} style={{ width: "100%", height: "70vh", border: "1px solid var(--line)", borderRadius: 10 }} />
          <a href={url} target="_blank" rel="noopener" style={{ display: "block", marginTop: 8, color: "var(--teal)", fontWeight: 600 }}>
            Open full screen
          </a>
        </>
      ) : (
        <a href={url} download={file.name} style={{ display: "block", color: "var(--teal)", fontWeight: 600 }}>
          ⬇ Download {file.name}
        </a>
      )}
      <button className="ghost" style={{ width: "100%", marginTop: 10 }} onClick={() => modal.open(<CustomerFiles customerId={back} />)}>
        ‹ Back to files
      </button>
    </>
  );
}
