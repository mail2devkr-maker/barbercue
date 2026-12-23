import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { AccountStackParamList } from '../navigation/types';
import { Chat } from './owner/OwnerConnectChatScreen';

type Props = NativeStackScreenProps<AccountStackParamList, 'Conversation'>;

/** One chat with a salon, from the customer's (or job applicant's) side. */
export default function ConversationScreen({ route, navigation }: Props) {
  const id = route.params.conversationId;
  return <Chat key={id} id={id} side="CUSTOMER" navigation={navigation} />;
}
