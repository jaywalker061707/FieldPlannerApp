"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

type ModalApi = { open: (node: ReactNode) => void; close: () => void };
const ModalContext = createContext<ModalApi>({ open: () => {}, close: () => {} });

export function useModal() {
  return useContext(ModalContext);
}

export function ModalHost({ children }: { children: ReactNode }) {
  const [node, setNode] = useState<ReactNode>(null);
  const open = useCallback((n: ReactNode) => setNode(n), []);
  const close = useCallback(() => setNode(null), []);
  return (
    <ModalContext.Provider value={{ open, close }}>
      {children}
      {node && (
        <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && close()}>
          <div className="modal">{node}</div>
        </div>
      )}
    </ModalContext.Provider>
  );
}

export function ModalTitle({ children }: { children: ReactNode }) {
  const { close } = useModal();
  return (
    <h2>
      <span>{children}</span>
      <button className="x" type="button" onClick={close} aria-label="Close">
        ✕
      </button>
    </h2>
  );
}

export function copyText(text: string, okMessage: string) {
  if (navigator.clipboard?.writeText)
    navigator.clipboard.writeText(text).then(
      () => alert(okMessage),
      () => prompt("Copy these:", text),
    );
  else prompt("Copy these:", text);
}

export function openMailto(emails: string[]) {
  if (!emails.length) {
    alert("Nobody with an email address is selected.");
    return;
  }
  location.href =
    emails.length === 1 ? "mailto:" + encodeURIComponent(emails[0]) : "mailto:?bcc=" + emails.map(encodeURIComponent).join(",");
}

export function download(name: string, body: BlobPart, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name;
  a.click();
}
