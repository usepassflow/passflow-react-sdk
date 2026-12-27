import { type FC, useContext, useState } from 'react';
import { TenantMembersView } from '@/components/ui';
import { NavigationContext } from '@/context';
import { withHydration } from '@/hocs/with-hydration';
import { useTenantMembers } from '@/hooks/use-tenant-members';
import { useUser } from '@/hooks/use-user';
import { copyToClipboard } from '@/utils/copy-to-clipboard';
import { PageFrame, useSettingsSettled } from '../page-frame';
import { tenantMembersLoadingMessage, tenantMembersTitle } from './labels';
import { defaultInvitationUrl, type TenantMembersScreenInput, tenantMembersScreen } from './screen';

export type TenantMembersProps = {
  /** The tenant whose members are shown. */
  tenantId: string;
  /** The heading. Defaults to "Members". */
  title?: string;
  /**
   * The full address of your app's invitation page, without a query. A copied link opens it with `?invite_token=`.
   * Defaults to the provider's own invitation screen where the provider shows the sign-in screens
   * (`signInRequired`), else to the link the server gives.
   */
  invitationUrl?: string;
};

type CardProps = TenantMembersProps & { framed?: boolean };

const Members: FC<CardProps> = ({ tenantId, title = tenantMembersTitle, invitationUrl, framed }) => {
  const members = useTenantMembers(tenantId);
  const { id: userId } = useUser();
  const { gate } = useContext(NavigationContext);
  const [copyResult, setCopyResult] = useState<TenantMembersScreenInput['copyResult']>(null);

  return (
    <TenantMembersView
      framed={framed}
      title={title}
      state={tenantMembersScreen({
        members,
        userId,
        invitationUrl: invitationUrl ?? defaultInvitationUrl(gate, window.location.origin),
        copyResult,
        onCopy: (link) => void copyToClipboard(link).then((ok) => setCopyResult({ link, ok })),
      })}
    />
  );
};

const Card: FC<CardProps> = (props) =>
  useSettingsSettled() ? (
    <Members key={props.tenantId} {...props} />
  ) : (
    <TenantMembersView
      framed={props.framed}
      title={props.title ?? tenantMembersTitle}
      state={{ kind: 'loading', message: tenantMembersLoadingMessage }}
    />
  );

/**
 * The members of one tenant and its open invitations: invite someone by email or with a link, change a role, remove a
 * member, send an invitation again and cancel it. A user who may not manage the tenant sees a line that says so.
 *
 * Render it for a signed-in user inside `PassflowProvider`, in a page of your own. Several can stand on one page. For
 * the whole page use `TenantMembersPage`.
 */
export const TenantMembers: FC<TenantMembersProps> = withHydration(({ tenantId, title, invitationUrl }: TenantMembersProps) => (
  <Card tenantId={tenantId} title={title} invitationUrl={invitationUrl} />
));

export type TenantMembersPageProps = TenantMembersProps;

/**
 * `TenantMembers` as a whole page: the app's logo, the title, a centred card and the branding line. Give it a route of
 * its own and put no layout around it.
 */
export const TenantMembersPage: FC<TenantMembersPageProps> = withHydration((props: TenantMembersPageProps) => (
  <PageFrame title={props.title ?? tenantMembersTitle}>
    <Card {...props} framed />
  </PageFrame>
));
