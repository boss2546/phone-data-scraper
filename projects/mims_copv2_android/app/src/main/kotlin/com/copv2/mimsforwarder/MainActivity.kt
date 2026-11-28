package com.copv2.mimsforwarder

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.core.content.ContextCompat
import com.copv2.mimsforwarder.data.ForwarderRepository
import com.copv2.mimsforwarder.service.ForwarderService
import com.copv2.mimsforwarder.ui.main.MainScreen
import com.copv2.mimsforwarder.ui.theme.MIMSForwarderTheme

class MainActivity : ComponentActivity() {

  private val notifPermissionLauncher = registerForActivityResult(
    ActivityResultContracts.RequestPermission(),
  ) {
    ForwarderService.start(this)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()
    setContent {
      MIMSForwarderTheme {
        Surface(
          modifier = Modifier.fillMaxSize(),
          color = MaterialTheme.colorScheme.background,
        ) {
          MainScreen(onRequestStartService = ::requestPermissionsAndStart)
        }
      }
    }
  }

  override fun onResume() {
    super.onResume()
    ForwarderRepository.refreshPermissionsStatus(this)
  }

  private fun requestPermissionsAndStart() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(
        this,
        Manifest.permission.POST_NOTIFICATIONS,
      ) == PackageManager.PERMISSION_GRANTED
      if (!granted) {
        notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        return
      }
    }
    ForwarderService.start(this)
  }
}
