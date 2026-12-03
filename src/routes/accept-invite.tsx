import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { acceptInvitation, getInvitation } from "@/lib/employees.functions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/accept-invite")({
  head: () => ({ meta: [{ name: "referrer", content: "no-referrer" }] }),
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search["token"] === "string" ? search["token"] : "",
  }),
  component: AcceptInvitePage,
});
function AcceptInvitePage() {
  const { token } = Route.useSearch();
  const invite = useQuery({
    queryKey: ["invitation", token],
    enabled: Boolean(token),
    retry: false,
    queryFn: () => getInvitation({ data: { token } }),
  });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const accept = useMutation({
    mutationFn: () => acceptInvitation({ data: { token, password } }),
    onSuccess: () => setDone(true),
  });
  return (
    <main className="grid min-h-screen place-items-center bg-gradient-to-br from-[#e8f7f9] via-background to-accent/40 p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <span className="mb-2 grid size-12 place-items-center rounded-2xl bg-[#17243d] text-white">
            <ShieldCheck className="size-6" />
          </span>
          <CardTitle>
            {done
              ? "Your account is ready"
              : `Welcome${invite.data?.full_name ? `, ${invite.data.full_name}` : ""}`}
          </CardTitle>
          <CardDescription>
            {done
              ? "Your Gwero OS account has been activated."
              : "Set a secure password to activate your invited account."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {done ? (
            <>
              <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
                <CheckCircle2 className="size-5" />
                Password set successfully.
              </div>
              <Button className="w-full" onClick={() => window.location.assign("/login")}>
                Continue to sign in
              </Button>
            </>
          ) : invite.error ? (
            <p className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive">
              {invite.error.message}
            </p>
          ) : (
            <>
              <div>
                <Label>Email</Label>
                <Input
                  value={invite.data?.email || "Loading invitation…"}
                  disabled
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label>New password</Label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1.5"
                />
                <p className="mt-1 text-xs text-muted-foreground">At least 10 characters.</p>
              </div>
              <div>
                <Label>Confirm password</Label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  className="mt-1.5"
                />
              </div>
              {accept.error ? (
                <p className="text-sm text-destructive">{accept.error.message}</p>
              ) : null}
              <Button
                className="w-full"
                disabled={
                  invite.isLoading ||
                  password.length < 10 ||
                  password !== confirm ||
                  accept.isPending
                }
                onClick={() => accept.mutate()}
              >
                {accept.isPending ? "Activating…" : "Activate account"}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
