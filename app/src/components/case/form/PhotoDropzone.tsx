"use client";

import { ImageIcon, XIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formExtra } from "./form-strings";

/** File picker with drag-and-drop and a preview thumbnail. The `File` lives in the parent. */
export function PhotoDropzone({
  file,
  onChange,
  describedBy,
  invalid,
  hint,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  describedBy?: string;
  invalid?: boolean;
  hint: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const preview = useMemo(
    () =>
      file && file.type.startsWith("image/") && typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(file)
        : null,
    [file],
  );
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const dropped = e.dataTransfer.files?.[0];
        if (dropped) onChange(dropped);
      }}
      className={cn(
        "flex flex-wrap items-center gap-4 rounded-xl border-2 border-dashed px-4 py-4",
        dragging ? "border-primary bg-accent" : invalid ? "border-destructive" : "border-input",
      )}
    >
      <input
        ref={inputRef}
        id="field-photo"
        type="file"
        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        className="sr-only"
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          if (picked) onChange(picked);
        }}
      />
      {file ? (
        <>
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element -- blob URL preview, not optimisable
            <img src={preview} alt="" className="size-16 rounded-md object-cover" />
          ) : (
            <ImageIcon aria-hidden className="size-8 text-muted-foreground" />
          )}
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{file.name}</span>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={formExtra.photoRemove}
            onClick={() => {
              onChange(null);
              if (inputRef.current) inputRef.current.value = "";
            }}
          >
            <XIcon aria-hidden />
          </Button>
        </>
      ) : (
        <>
          <ImageIcon aria-hidden className="size-8 text-muted-foreground" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">{formExtra.photoDrop}</p>
            {hint ? <p className="text-muted-foreground">{hint}</p> : null}
            <p className="text-muted-foreground">{formExtra.photoFormats}</p>
          </div>
          <Button type="button" variant="outline" className="h-10! px-5!" onClick={() => inputRef.current?.click()}>
            {formExtra.photoChoose}
          </Button>
        </>
      )}
    </div>
  );
}
