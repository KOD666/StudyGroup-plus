"use client";

import React, { useSyncExternalStore } from "react";
import { isBookmarked, saveBookmarkToggle, subscribeBookmarks } from "@/lib/bookmarks";
import { toast } from "@/components/ui/Toaster";

/** Folded corner that bookmarks a card. The parent needs `position: relative`. */
export function DogEar({ id, title }: { id: string; title: string }) {
  const saved = useSyncExternalStore(subscribeBookmarks, () => isBookmarked(id), () => false);

  return (
    <button
      type="button"
      className="sg-ear"
      aria-pressed={saved}
      aria-label={`Bookmark ${title}`}
      title={saved ? "Bookmarked on this device" : "Bookmark on this device"}
      onClick={(e) => {
        e.stopPropagation();
        if (!saveBookmarkToggle(id)) toast.error("This browser would not save the bookmark.");
      }}
    >
      <i aria-hidden="true" />
    </button>
  );
}
