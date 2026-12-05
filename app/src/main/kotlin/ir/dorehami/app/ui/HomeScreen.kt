package ir.dorehami.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import ir.dorehami.app.chat.ChatRepository
import ir.dorehami.app.chat.Conversation
import ir.dorehami.app.chat.ConversationKind
import ir.dorehami.app.data.SessionStore
import kotlinx.coroutines.launch

private enum class HomeSection(val title:String) {
    PRIVATE("چت خصوصی"), GROUPS("گروه‌ها"), TICKETS("تیک‌ها")
}
private enum class BottomSection(val title:String,val icon:String) {
    MAP("نقشه","📍"),
    FRIENDS("دوستان","👥"),
    CALLS("تماس‌ها","📞"),
    MORE("بیشتر","☷")
}

@Composable
fun HomeScreen(
    name:String,
    repo:ChatRepository,
    store:SessionStore,
    hasBiometricCredential:Boolean,
    onRemoveBiometric:()->Unit,
    onLogout:()->Unit,
) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var open by remember { mutableStateOf<Conversation?>(null) }
    var refresh by remember { mutableStateOf(0) }
    var confirmBiometricRemoval by remember { mutableStateOf(false) }
    var showProfile by remember { mutableStateOf(false) }
    var utilityPage by remember { mutableStateOf<String?>(null) }
    val drawerState=rememberDrawerState(DrawerValue.Closed)
    val scope=rememberCoroutineScope()

    val current=open
    if(current!=null) {
        ChatScreen(repo,current) { open=null;refresh++ }
        return
    }

    ModalNavigationDrawer(
        drawerState=drawerState,
        gesturesEnabled=utilityPage==null && !showProfile,
        drawerContent={
            ModalDrawerSheet {
                Column(Modifier.fillMaxHeight().padding(horizontal=16.dp)) {
                    Spacer(Modifier.height(28.dp))
                    Text("دورهمی",style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.ExtraBold,color=MaterialTheme.colorScheme.primary)
                    Text(if(name.isBlank()) "کاربر دورهمی" else name,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(20.dp))
                    HorizontalDivider()
                    Spacer(Modifier.height(10.dp))
                    NavigationDrawerItem(
                        label={Text("پروفایل")},
                        selected=showProfile,
                        onClick={showProfile=true;utilityPage=null;scope.launch { drawerState.close() }},
                        icon={Text("👤")},
                    )
                    NavigationDrawerItem(
                        label={Text("پشتیبانی")},
                        selected=utilityPage=="پشتیبانی",
                        onClick={utilityPage="پشتیبانی";showProfile=false;scope.launch { drawerState.close() }},
                        icon={Text("🎧")},
                    )
                    NavigationDrawerItem(
                        label={Text("تنظیمات")},
                        selected=utilityPage=="تنظیمات",
                        onClick={utilityPage="تنظیمات";showProfile=false;scope.launch { drawerState.close() }},
                        icon={Text("⚙️")},
                    )
                    Spacer(Modifier.weight(1f))
                    HorizontalDivider()
                    Spacer(Modifier.height(10.dp))
                    Text("سایر امکانات",style=MaterialTheme.typography.labelLarge,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("گزینه‌های تکمیلی در همین منو قرار می‌گیرند.",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(20.dp))
                }
            }
        },
    ) {
        Scaffold(
            containerColor=MaterialTheme.colorScheme.background,
            topBar={
                Column {
                    Surface(color=MaterialTheme.colorScheme.surface,tonalElevation=1.dp) {
                        Row(
                            Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal=12.dp,vertical=7.dp),
                            verticalAlignment=Alignment.CenterVertically,
                        ) {
                            Surface(
                                onClick={showProfile=true;utilityPage=null},
                                shape=CircleShape,
                                color=MaterialTheme.colorScheme.primaryContainer,
                                modifier=Modifier.size(42.dp),
                            ) {
                                Box(contentAlignment=Alignment.Center) { Text("👤",style=MaterialTheme.typography.titleLarge) }
                            }
                            IconButton(onClick={scope.launch { drawerState.open() }}) {
                                Text("☰",style=MaterialTheme.typography.headlineSmall,color=MaterialTheme.colorScheme.primary)
                            }
                            Spacer(Modifier.weight(1f))
                            Column(horizontalAlignment=Alignment.End) {
                                Text("دورهمی",style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.ExtraBold,color=MaterialTheme.colorScheme.primary)
                                Text("آدم‌ها، نزدیک‌تر از همیشه",style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                    if(!showProfile && utilityPage==null) {
                        TabRow(selectedTabIndex=tab) {
                            HomeSection.values().forEachIndexed { index,section ->
                                Tab(
                                    selected=tab==index,
                                    onClick={tab=index},
                                    text={Text(section.title,fontWeight=if(tab==index) FontWeight.Bold else FontWeight.Normal)},
                                )
                            }
                        }
                    }
                }
            },
            bottomBar={
                NavigationBar(
                    containerColor=MaterialTheme.colorScheme.surface,
                    contentColor=MaterialTheme.colorScheme.onSurface,
                    tonalElevation=8.dp,
                ) {
                    BottomSection.values().forEach { section ->
                        NavigationBarItem(
                            selected=utilityPage==section.title,
                            onClick={
                                when(section) {
                                    BottomSection.MORE -> scope.launch { drawerState.open() }
                                    else -> { utilityPage=section.title;showProfile=false }
                                }
                            },
                            icon={Text(section.icon)},
                            label={Text(section.title)},
                        )
                    }
                }
            },
        ) { inner ->
            Box(Modifier.fillMaxSize().padding(inner)) {
                when {
                    showProfile -> ProfileContent(
                        name=name,
                        hasBiometricCredential=hasBiometricCredential,
                        onRemoveBiometric={confirmBiometricRemoval=true},
                        onLogout=onLogout,
                    )
                    utilityPage=="نقشه" -> UtilityPlaceholder("نقشه","بخش نقشه با مجوز صریح مکان‌یابی و فقط هنگام استفاده فعال خواهد شد.","📍")
                    utilityPage=="دوستان" -> UtilityPlaceholder("دوستان","فهرست دوستان و مدیریت درخواست‌های دوستی در این بخش قرار می‌گیرد.","👥")
                    utilityPage=="استوری" -> UtilityPlaceholder("استوری","استوری‌ها با محدودیت مخاطبان مصوب و انقضای ۲۴ ساعته در این بخش نمایش داده می‌شوند.","⭕")
                    utilityPage=="تماس‌ها" -> UtilityPlaceholder("تماس‌ها","تماس صوتی و تصویری پس از تکمیل زیرساخت امن تماس فعال می‌شود.","📞")
                    utilityPage=="پشتیبانی" -> SupportSafetyScreen(store)
                    utilityPage=="تنظیمات" -> UtilityPlaceholder("تنظیمات","تنظیمات حساب، حریم خصوصی و اعلان‌ها در این بخش قرار می‌گیرند.","⚙️")
                    tab==0 -> HomeTabHeader("چت خصوصی","گفتگوهای خصوصی شما",onStoriesClick={utilityPage="استوری"}) {
                        ChatListScreen(repo,refresh,ConversationKind.DIRECT) { open=it }
                    }
                    tab==1 -> HomeTabHeader("گروه‌ها","پیام‌ها و محتوای گروهی پس از ۲۴ ساعت حذف می‌شوند",onStoriesClick={utilityPage="استوری"}) {
                        ChatListScreen(repo,refresh,ConversationKind.GROUP) { open=it }
                    }
                    else -> Column(Modifier.fillMaxSize()) {\n                        HomeStoriesStrip { utilityPage="استوری" }\n                        SupportSafetyScreen(store)\n                    }
                }
            }
        }
    }

    if(confirmBiometricRemoval) {
        AlertDialog(
            onDismissRequest={confirmBiometricRemoval=false},
            title={Text("حذف ورود بیومتریک")},
            text={Text("کلید ورود با اثر انگشت این دستگاه از حساب شما حذف می‌شود. برای ورود بعدی می‌توانید از رمز عبور استفاده کنید.")},
            confirmButton={
                TextButton(onClick={confirmBiometricRemoval=false;onRemoveBiometric()}) { Text("حذف") }
            },
            dismissButton={TextButton(onClick={confirmBiometricRemoval=false}) { Text("انصراف") }},
        )
    }
}

@Composable
private fun HomeTabHeader(title:String,subtitle:String,onStoriesClick:()->Unit,content:@Composable ()->Unit) {
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxWidth().padding(horizontal=18.dp,vertical=14.dp)) {
            Text(title,style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.ExtraBold)
            Text(subtitle,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
        content()
    }
}

@Composable
private fun HomeStoriesStrip(onOpen:()->Unit) {
    Column(Modifier.fillMaxWidth().padding(top=10.dp,bottom=6.dp)) {
        Row(Modifier.fillMaxWidth().padding(horizontal=18.dp),verticalAlignment=Alignment.CenterVertically) {
            Text("استوری‌ها",style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            Text("۲۴ ساعت",style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal=14.dp,vertical=10.dp),
            horizontalArrangement=Arrangement.spacedBy(14.dp),
        ) {
            Surface(onClick=onOpen,shape=RoundedCornerShape(18.dp),color=MaterialTheme.colorScheme.surface,tonalElevation=1.dp,modifier=Modifier.width(88.dp)) {
                Column(Modifier.padding(horizontal=8.dp,vertical=10.dp),horizontalAlignment=Alignment.CenterHorizontally) {
                    Surface(shape=CircleShape,color=MaterialTheme.colorScheme.primaryContainer,modifier=Modifier.size(54.dp)) {
                        Box(contentAlignment=Alignment.Center) {
                            Text("+",style=MaterialTheme.typography.headlineMedium,color=MaterialTheme.colorScheme.primary)
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                    Text("استوری من",style=MaterialTheme.typography.labelMedium,fontWeight=FontWeight.SemiBold)
                }
            }
            Column(Modifier.width(210.dp).height(78.dp).padding(vertical=4.dp),verticalArrangement=Arrangement.Center) {
                Text("استوری دوستان اینجا نمایش داده می‌شود",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                Text("فقط مخاطبان متقابل؛ با ماندگاری ۲۴ ساعت",style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun UtilityPlaceholder(title:String,description:String,emoji:String) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment=Alignment.CenterHorizontally,
        verticalArrangement=Arrangement.Center,
    ) {
        Text(emoji,style=MaterialTheme.typography.displayMedium)
        Spacer(Modifier.height(12.dp))
        Text(title,style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text(description,style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun ProfileContent(
    name:String,
    hasBiometricCredential:Boolean,
    onRemoveBiometric:()->Unit,
    onLogout:()->Unit,
) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=20.dp,vertical=22.dp),
        horizontalAlignment=Alignment.CenterHorizontally,
    ) {
        Text("پروفایل من",modifier=Modifier.fillMaxWidth(),style=MaterialTheme.typography.headlineSmall,fontWeight=FontWeight.ExtraBold,color=MaterialTheme.colorScheme.onBackground)
        Spacer(Modifier.height(22.dp))
        Surface(shape=CircleShape,color=MaterialTheme.colorScheme.primaryContainer,modifier=Modifier.size(88.dp)) {
            Box(contentAlignment=Alignment.Center) { Text("👤",style=MaterialTheme.typography.headlineLarge) }
        }
        Spacer(Modifier.height(14.dp))
        Text(if(name.isBlank()) "کاربر دورهمی" else name,style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
        Text("مدیریت اطلاعات و امنیت حساب",color=MaterialTheme.colorScheme.onSurfaceVariant,style=MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(26.dp))
        ProfileSectionCard(title="امنیت حساب") {
            Row(verticalAlignment=Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("ورود با اثر انگشت",style=MaterialTheme.typography.bodyLarge,fontWeight=FontWeight.SemiBold)
                    Spacer(Modifier.height(3.dp))
                    Text("کلید امن این دستگاه",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Surface(shape=RoundedCornerShape(50),color=if(hasBiometricCredential) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant) {
                    Text(if(hasBiometricCredential) "فعال" else "غیرفعال",modifier=Modifier.padding(horizontal=12.dp,vertical=6.dp),color=if(hasBiometricCredential) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,style=MaterialTheme.typography.labelLarge)
                }
            }
            if(hasBiometricCredential) {
                Spacer(Modifier.height(14.dp))
                HorizontalDivider(color=MaterialTheme.colorScheme.outline.copy(alpha=0.55f))
                Spacer(Modifier.height(12.dp))
                OutlinedButton(onClick=onRemoveBiometric,modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(14.dp)) {
                    Text("حذف ورود با اثر انگشت این دستگاه")
                }
            }
        }
        Spacer(Modifier.height(14.dp))
        ProfileSectionCard(title="حریم خصوصی و اطلاعات") {
            Text("تنظیمات نمایش وضعیت آنلاین، اطلاعات پروفایل و ارتباط‌ها در مرحله بعدی به این بخش اضافه می‌شوند. تا زمان اتصال تنظیمات به سرور، گزینه نمایشی یا ذخیره‌نشونده‌ای فعال نشده است.",style=MaterialTheme.typography.bodyMedium,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(24.dp))
        OutlinedButton(onClick=onLogout,modifier=Modifier.fillMaxWidth().height(50.dp),shape=RoundedCornerShape(14.dp),colors=ButtonDefaults.outlinedButtonColors(contentColor=MaterialTheme.colorScheme.error)) {
            Text("خروج از حساب",fontWeight=FontWeight.Bold)
        }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun ProfileSectionCard(title:String,content:@Composable ColumnScope.()->Unit) {
    Surface(shape=RoundedCornerShape(20.dp),color=MaterialTheme.colorScheme.surface,tonalElevation=1.dp,modifier=Modifier.fillMaxWidth()) {
        Column(Modifier.padding(18.dp)) {
            Text(title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            Spacer(Modifier.height(14.dp))
            content()
        }
    }
}
