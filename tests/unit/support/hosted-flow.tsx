import { useContext, type PropsWithChildren } from 'react';
import { HostedFlowContext, NavigationContext } from '@/context';
import { judgeTarget, type HostedPlace } from '@/utils/hosted-target';
import { provider } from './hosted-page';

export function flow(target?: string | null, mount = '/web', handOff?: { scopes: string[]; state: string }) {
  const place: HostedPlace = { href: location.href, mount, signInPath: mount + '/signin' };
  const value = { place, target: judgeTarget(target, place) };
  const Provider = provider({ handOff, googleNative: true, scopes: ['openid'] });
  function Routes({ children }: PropsWithChildren) {
    const navigation = useContext(NavigationContext);
    return (
      <NavigationContext.Provider value={{ ...navigation, signInPath: place.signInPath }}>
        <HostedFlowContext.Provider value={value}>{children}</HostedFlowContext.Provider>
      </NavigationContext.Provider>
    );
  }
  return function Wrapper({ children }: PropsWithChildren) {
    return <Provider><Routes>{children}</Routes></Provider>;
  };
}
