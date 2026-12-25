import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Timestamp } from "@/components/ui/timestamp";
import { useMarketBan } from "@/hooks/use-market-ban";
import { m } from "@/i18n/messages";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { IconBan } from "@tabler/icons-react";

type Props = {
  className?: string;
};

/**
 * Tells a market-banned user what they can't do and until when, never why.
 * Shows nothing for anyone else.
 */
export default function MarketBanAlert({ className }: Props) {
  const ban = useMarketBan();
  if (ban === null) return null;

  const { until } = ban;
  return (
    <Alert role="status" variant="destructive" className={className}>
      <IconBan />
      <AlertTitle>
        {until === null ? (
          m.market_ban_title()
        ) : (
          <ParaglideMessage
            message={m.market_ban_title_until}
            inputs={{ time: "" }}
            markup={{
              time: () => (
                <Timestamp date={until} format={{ dateStyle: "medium", timeStyle: "short" }} />
              ),
            }}
          />
        )}
      </AlertTitle>
      <AlertDescription>{m.market_ban_body()}</AlertDescription>
    </Alert>
  );
}
