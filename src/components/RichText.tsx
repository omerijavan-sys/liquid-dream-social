import { Fragment } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { findByUsername } from "@/lib/people";

/** #hashtags and @mentions in captions and comments become links, like on Instagram. */
const TOKEN = /([#@][\p{L}\p{N}_.]{1,40})/gu;

export const extractHashtags = (text: string) =>
  [...new Set([...(text.matchAll(/#([\p{L}\p{N}_]{1,40})/gu))].map((m) => m[1].toLowerCase()))];

const RichText = ({ text, className }: { text: string; className?: string }) => {
  const navigate = useNavigate();
  const openMention = async (name: string) => {
    const id = await findByUsername(name);
    if (id) navigate(`/profile/${id}`);
    else toast.error(`@${name} isn't on Primegram`);
  };
  const parts = text.split(TOKEN);
  return (
    <span className={className} translate="no">
      {parts.map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        const word = part.slice(1).replace(/\.+$/, "");
        const trailing = part.slice(1 + word.length);
        if (part[0] === "#") {
          return (
            <Fragment key={i}>
              <button type="button" onClick={(e) => { e.stopPropagation(); navigate(`/tag/${encodeURIComponent(word.toLowerCase())}`); }} className="font-medium text-primary hover:underline">#{word}</button>{trailing}
            </Fragment>
          );
        }
        return (
          <Fragment key={i}>
            <button type="button" onClick={(e) => { e.stopPropagation(); void openMention(word); }} className="font-medium text-primary hover:underline">@{word}</button>{trailing}
          </Fragment>
        );
      })}
    </span>
  );
};

export default RichText;
